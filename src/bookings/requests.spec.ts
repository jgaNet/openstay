import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';
import { bookingRequestTtlFromEnvironment, DEFAULT_BOOKING_REQUEST_TTL_SECONDS } from './bookings';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

const DAY_MS = 86_400_000;

/** The date `days` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
function daysFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('booking on request', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-requests-'));
    databasePath = join(folder, 'openstay.db');
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  async function start(options: { bookingRequestTtlSeconds?: number } = {}): Promise<Application> {
    app = await createApplication({ databasePath, ...options });
    await app.start(0);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token, headers = {} }: { body?: unknown; token?: string; headers?: Record<string, string> } = {},
  ): Promise<Reply> {
    const sent: Record<string, string> = { ...headers };
    if (body !== undefined) {
      sent['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      sent.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers: sent,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  let accountCount = 0;
  async function accountWith(roles: string[]): Promise<string> {
    const email = `req${++accountCount}@example.com`;
    expect((await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } })).status).toBe(
      201,
    );
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  /** Creates a listing for `token`, publishes it, sets its booking mode, and returns its id. */
  async function listingIn(token: string, mode: 'instant' | 'request' = 'request'): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    const id = created.body.id as string;
    await request('POST', `/listings/${id}/publish`, { token });
    expect((await request('PUT', `/listings/${id}/booking-mode`, { token, body: { mode } })).status).toBe(200);
    return id;
  }

  const stay = (listingId: string, { startsIn = 10, nights = 3, guests = 2 } = {}) => ({
    listingId,
    checkIn: daysFromToday(startsIn),
    checkOut: daysFromToday(startsIn + nights),
    guests,
  });

  async function quoteFor(token: string, body: Record<string, unknown>): Promise<string> {
    const asked = await request('POST', '/quotes', { token, body });
    expect(asked.status).toBe(201);
    return asked.body.id as string;
  }

  /** Books the stay for `token` and returns the booking's id, which must be given (201). */
  async function bookedStay(token: string, listingId: string, options?: { startsIn?: number; nights?: number }) {
    const booked = await request('POST', '/bookings', {
      token,
      body: { quoteId: await quoteFor(token, stay(listingId, options)) },
    });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  /** Makes a request for a stay and returns the booking's id, which reads as requested. */
  async function requestedStay(token: string, listingId: string, options?: { startsIn?: number; nights?: number }) {
    const id = await bookedStay(token, listingId, options);
    expect((await request('GET', `/bookings/${id}`, { token })).body.status).toBe('requested');
    return id;
  }

  /** The availability of each night of the stay in `startsIn` days, as the calendar shows it. */
  async function available(listingId: string, startsIn: number, nights: number): Promise<boolean[]> {
    const reading = await request(
      'GET',
      `/listings/${listingId}/calendar?from=${daysFromToday(startsIn)}&to=${daysFromToday(startsIn + nights)}`,
    );
    return (reading.body as { available: boolean }[]).map(night => night.available);
  }

  const searchFor = async (checkInDays: number, checkOutDays: number) =>
    (
      await request(
        'GET',
        `/listings?city=Lisbon&checkIn=${daysFromToday(checkInDays)}&checkOut=${daysFromToday(checkOutDays)}`,
      )
    ).body as { id: string }[];

  /** Moves a waiting request's time to the past, as if its time had run out. */
  function lapse(bookingId: string): void {
    const database = new DatabaseSync(databasePath);
    try {
      database
        .prepare('UPDATE bookings SET expires_at = ? WHERE id = ?')
        .run(new Date(Date.now() - 1000).toISOString(), bookingId);
    } finally {
      database.close();
    }
  }

  describe('making a request', () => {
    it('answers the id of a request, which reads as requested and waits a day for its host', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      const quoteId = await quoteFor(token, stay(listing));
      const before = Date.now();
      const made = await request('POST', '/bookings', { token, body: { quoteId } });
      const after = Date.now();

      expect(made.status).toBe(201);
      expect(Object.keys(made.body)).toEqual(['id']);
      const read = (await request('GET', `/bookings/${made.body.id}`, { token })).body;
      expect(read.status).toBe('requested');
      const expires = Date.parse(read.expiresAt);
      expect(expires).toBeGreaterThanOrEqual(before + DEFAULT_BOOKING_REQUEST_TTL_SECONDS * 1000);
      expect(expires).toBeLessThanOrEqual(after + DEFAULT_BOOKING_REQUEST_TTL_SECONDS * 1000);
    });

    it('holds its nights: the calendar shows them unavailable and a search leaves the listing out', async () => {
      await start();
      const listing = await listingIn(await host());
      await requestedStay(await traveller(), listing, { startsIn: 10, nights: 2 });

      expect(await available(listing, 9, 4)).toEqual([true, false, false, true]);
      expect((await searchFor(10, 11)).map(found => found.id)).toEqual([]);
      expect((await searchFor(20, 21)).map(found => found.id)).toEqual([listing]);
    });

    it('holds its nights against a quote and a booking by anyone else', async () => {
      await start();
      const listing = await listingIn(await host());
      // Given while the nights are still free: the refusal comes at booking, as for a booked night.
      const earlierGuest = await traveller();
      const earlier = await quoteFor(earlierGuest, stay(listing, { startsIn: 10, nights: 3 }));
      await requestedStay(await traveller(), listing, { startsIn: 10, nights: 3 });

      const booked = await request('POST', '/bookings', { token: earlierGuest, body: { quoteId: earlier } });
      expect(booked.status).toBe(409);
      const asked = await request('POST', '/quotes', {
        token: await traveller(),
        body: stay(listing, { startsIn: 11 }),
      });
      expect(asked.status).toBe(409);
    });

    it('holds its nights against the host blocking them', async () => {
      await start();
      const token = await host();
      const listing = await listingIn(token);
      await requestedStay(await traveller(), listing, { startsIn: 10, nights: 1 });
      const blocked = await request('POST', `/listings/${listing}/block`, {
        token,
        body: { from: daysFromToday(10), to: daysFromToday(11) },
      });
      expect(blocked.status).toBe(409);
    });

    it('is confirmed at once on an instant listing, as before', async () => {
      await start();
      const listing = await listingIn(await host(), 'instant');
      const token = await traveller();
      const id = await bookedStay(token, listing);
      const read = (await request('GET', `/bookings/${id}`, { token })).body;
      expect(read.status).toBe('confirmed');
      expect(read).not.toHaveProperty('expiresAt');
    });
  });

  describe('the host decides', () => {
    it('accepts a request: the booking is confirmed, keeps its nights, and no longer has an expiry', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken);
      const token = await traveller();
      const id = await requestedStay(token, listing, { startsIn: 10, nights: 2 });

      const accepted = await request('POST', `/bookings/${id}/accept`, { token: hostToken });
      expect(accepted.status).toBe(200);
      expect(accepted.body).toMatchObject({ id, status: 'confirmed' });
      expect(accepted.body).not.toHaveProperty('expiresAt');
      expect((await request('GET', `/bookings/${id}`, { token })).body.status).toBe('confirmed');
      expect(await available(listing, 10, 2)).toEqual([false, false]);
    });

    it('declines a request: the booking is declined, and its nights are free again', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken);
      const token = await traveller();
      const id = await requestedStay(token, listing, { startsIn: 10, nights: 2 });

      const declined = await request('POST', `/bookings/${id}/decline`, { token: hostToken });
      expect(declined.status).toBe(200);
      expect(declined.body).toMatchObject({ id, status: 'declined' });
      expect(await available(listing, 10, 2)).toEqual([true, true]);
      expect((await searchFor(10, 12)).map(found => found.id)).toEqual([listing]);
      expect((await request('GET', `/bookings/${id}`, { token })).body.status).toBe('declined');
    });

    it('lets another traveller book the nights once the request is declined', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken);
      const id = await requestedStay(await traveller(), listing, { startsIn: 10, nights: 2 });
      await request('POST', `/bookings/${id}/decline`, { token: hostToken });

      const nextGuest = await traveller();
      const next = await bookedStay(nextGuest, listing, { startsIn: 10, nights: 2 });
      expect((await request('GET', `/bookings/${next}`, { token: nextGuest })).body.status).toBe('requested');
    });

    it('refuses a decision by the traveller with 403, by a host who is not the host with 404, and by no one signed in with 401', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      const id = await requestedStay(token, listing);

      expect((await request('POST', `/bookings/${id}/accept`, { token })).status).toBe(403);
      expect((await request('POST', `/bookings/${id}/decline`, { token })).status).toBe(403);
      expect((await request('POST', `/bookings/${id}/accept`, { token: await host() })).status).toBe(404);
      expect((await request('POST', `/bookings/${id}/decline`)).status).toBe(401);
      expect((await request('POST', '/bookings/no-such-booking/accept', { token })).status).toBe(404);
      expect((await request('GET', `/bookings/${id}`, { token })).body.status).toBe('requested');
    });

    it('refuses a second decision: a request accepted or declined is decided, with 409', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken);
      const token = await traveller();
      const accepted = await requestedStay(token, listing, { startsIn: 10, nights: 1 });
      const declined = await requestedStay(token, listing, { startsIn: 20, nights: 1 });
      await request('POST', `/bookings/${accepted}/accept`, { token: hostToken });
      await request('POST', `/bookings/${declined}/decline`, { token: hostToken });

      expect((await request('POST', `/bookings/${accepted}/decline`, { token: hostToken })).status).toBe(409);
      expect((await request('POST', `/bookings/${accepted}/accept`, { token: hostToken })).status).toBe(409);
      expect((await request('POST', `/bookings/${declined}/accept`, { token: hostToken })).status).toBe(409);
      expect((await request('GET', `/bookings/${accepted}`, { token })).body.status).toBe('confirmed');
      expect((await request('GET', `/bookings/${declined}`, { token })).body.status).toBe('declined');
    });

    it('refuses a decision on an instant booking, which has no one to decide it, with 409', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken, 'instant');
      const id = await bookedStay(await traveller(), listing);
      expect((await request('POST', `/bookings/${id}/accept`, { token: hostToken })).status).toBe(409);
      expect((await request('POST', `/bookings/${id}/decline`, { token: hostToken })).status).toBe(409);
    });
  });

  describe('a request expires', () => {
    it('reads as expired as soon as its time has passed, without anyone acting, and its nights are free again', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      const id = await requestedStay(token, listing, { startsIn: 10, nights: 2 });
      lapse(id);

      const read = (await request('GET', `/bookings/${id}`, { token })).body;
      expect(read.status).toBe('expired');
      expect(read).not.toHaveProperty('expiresAt');
      expect(await available(listing, 10, 2)).toEqual([true, true]);
      expect((await searchFor(10, 12)).map(found => found.id)).toEqual([listing]);
    });

    it('refuses accepting and declining an expired request, with 409', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken);
      const token = await traveller();
      const id = await requestedStay(token, listing);
      lapse(id);

      expect((await request('POST', `/bookings/${id}/accept`, { token: hostToken })).status).toBe(409);
      expect((await request('POST', `/bookings/${id}/decline`, { token: hostToken })).status).toBe(409);
      expect((await request('GET', `/bookings/${id}`, { token })).body.status).toBe('expired');
    });

    it('lets its nights be booked by someone else once it has expired', async () => {
      await start();
      const listing = await listingIn(await host());
      const id = await requestedStay(await traveller(), listing, { startsIn: 10, nights: 2 });
      lapse(id);

      const nextGuest = await traveller();
      const next = await bookedStay(nextGuest, listing, { startsIn: 10, nights: 2 });
      expect((await request('GET', `/bookings/${next}`, { token: nextGuest })).body.status).toBe('requested');
      expect((await request('GET', `/bookings/${id}`, { token: nextGuest })).status).toBe(404);
    });

    it('is expired in the lists too, with the request that waits still listed as requested', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken);
      const token = await traveller();
      const lapsed = await requestedStay(token, listing, { startsIn: 10, nights: 1 });
      const waiting = await requestedStay(token, listing, { startsIn: 20, nights: 1 });
      lapse(lapsed);

      const mine = (await request('GET', '/bookings/mine', { token })).body as { id: string; status: string }[];
      expect(mine.map(booking => [booking.id, booking.status])).toEqual([
        [waiting, 'requested'],
        [lapsed, 'expired'],
      ]);
      const forHost = (await request('GET', `/listings/${listing}/bookings`, { token: hostToken })).body as {
        id: string;
        status: string;
        expiresAt?: string;
      }[];
      expect(forHost.find(booking => booking.id === waiting)?.expiresAt).toEqual(expect.any(String));
    });

    it('waits for the number of seconds the application is started with', async () => {
      await start({ bookingRequestTtlSeconds: 60 });
      const listing = await listingIn(await host());
      const token = await traveller();
      const before = Date.now();
      const id = await requestedStay(token, listing);
      const expires = Date.parse((await request('GET', `/bookings/${id}`, { token })).body.expiresAt);
      expect(expires).toBeGreaterThanOrEqual(before + 60_000);
      expect(expires).toBeLessThanOrEqual(Date.now() + 60_000);
    });

    it('reads its time from BOOKING_REQUEST_TTL_SECONDS when the application is not given one', async () => {
      const previous = process.env.BOOKING_REQUEST_TTL_SECONDS;
      process.env.BOOKING_REQUEST_TTL_SECONDS = '120';
      try {
        await start();
      } finally {
        if (previous === undefined) {
          delete process.env.BOOKING_REQUEST_TTL_SECONDS;
        } else {
          process.env.BOOKING_REQUEST_TTL_SECONDS = previous;
        }
      }
      const listing = await listingIn(await host());
      const token = await traveller();
      const before = Date.now();
      const id = await requestedStay(token, listing);
      const expires = Date.parse((await request('GET', `/bookings/${id}`, { token })).body.expiresAt);
      expect(expires).toBeGreaterThanOrEqual(before + 120_000);
      expect(expires).toBeLessThanOrEqual(Date.now() + 120_000);
    });
  });

  describe('changes to the listing', () => {
    it('leaves a request already made a request when the listing becomes instant', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken);
      const token = await traveller();
      const id = await requestedStay(token, listing);

      await request('PUT', `/listings/${listing}/booking-mode`, { token: hostToken, body: { mode: 'instant' } });
      expect((await request('GET', `/bookings/${id}`, { token })).body.status).toBe('requested');
      expect((await request('POST', `/bookings/${id}/accept`, { token: hostToken })).body.status).toBe('confirmed');
    });

    it('leaves a booking confirmed when the listing becomes a request listing', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken, 'instant');
      const token = await traveller();
      const id = await bookedStay(token, listing);

      await request('PUT', `/listings/${listing}/booking-mode`, { token: hostToken, body: { mode: 'request' } });
      expect((await request('GET', `/bookings/${id}`, { token })).body.status).toBe('confirmed');
    });

    it('makes the next booking a request once the listing is set to request', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken, 'instant');
      await request('PUT', `/listings/${listing}/booking-mode`, { token: hostToken, body: { mode: 'request' } });
      const token = await traveller();
      const id = await bookedStay(token, listing);
      expect((await request('GET', `/bookings/${id}`, { token })).body.status).toBe('requested');
    });
  });
});

describe('the time a request waits, from BOOKING_REQUEST_TTL_SECONDS', () => {
  it('is 86400 seconds when it is not set or empty', () => {
    expect(bookingRequestTtlFromEnvironment(undefined)).toBe(86400);
    expect(bookingRequestTtlFromEnvironment('')).toBe(86400);
    expect(DEFAULT_BOOKING_REQUEST_TTL_SECONDS).toBe(86400);
  });

  it('is the whole number of seconds it is set to', () => {
    expect(bookingRequestTtlFromEnvironment('60')).toBe(60);
  });

  it('stops the application from starting when it is not a whole number of seconds, 1 or more', () => {
    for (const value of ['0', '-5', '1.5', 'soon', '1h']) {
      expect(() => bookingRequestTtlFromEnvironment(value)).toThrow(
        'BOOKING_REQUEST_TTL_SECONDS must be a whole number of seconds, 1 or more',
      );
    }
  });
});
