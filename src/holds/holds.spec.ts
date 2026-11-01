import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';
import { DEFAULT_HOLD_TTL_SECONDS, MAX_HOLDS_PER_TRAVELLER } from './holds';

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

interface StayOptions {
  startsIn?: number;
  nights?: number;
  guests?: number;
}

const daysFromToday = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

describe('holds', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-holds-'));
    databasePath = join(folder, 'openstay.db');
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  async function start(options: { holdTtlSeconds?: number } = {}): Promise<Application> {
    app = await createApplication({ databasePath, ...options });
    await app.start(0);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token }: { body?: unknown; token?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  // Each call signs up a new account, so a test may ask for as many as it needs.
  let accountCount = 0;
  async function accountWith(roles: string[]): Promise<string> {
    const email = `hold${++accountCount}@example.com`;
    const signedUp = await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } });
    expect(signedUp.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  /** Creates a listing for `token`, publishes it, and returns its id. */
  async function listingIn(token: string, overrides: Record<string, unknown> = {}): Promise<string> {
    const created = await request('POST', '/listings', { token, body: { ...DESCRIPTION, ...overrides } });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  const stay = (listingId: string, { startsIn = 10, nights = 3, guests = 2 }: StayOptions = {}) => ({
    listingId,
    checkIn: daysFromToday(startsIn),
    checkOut: daysFromToday(startsIn + nights),
    guests,
  });

  const holdStay = (token: string | undefined, listingId: string, options?: StayOptions) =>
    request('POST', '/holds', { token, body: stay(listingId, options) });

  /** Holds the stay and returns the hold's id, which must be given (201). */
  async function heldStay(token: string, listingId: string, options?: StayOptions) {
    const held = await holdStay(token, listingId, options);
    expect(held.status).toBe(201);
    return held.body.id as string;
  }

  async function quoteFor(token: string, body: Record<string, unknown>): Promise<string> {
    const asked = await request('POST', '/quotes', { token, body });
    expect(asked.status).toBe(201);
    return asked.body.id as string;
  }

  /** Books the stay for `token` and returns the reply to the booking. */
  const bookStay = async (token: string, listingId: string, options?: StayOptions) =>
    request('POST', '/bookings', { token, body: { quoteId: await quoteFor(token, stay(listingId, options)) } });

  const mine = async (token: string) =>
    (await request('GET', '/holds/mine', { token })).body as { id: string; expiresAt: string }[];

  /** The availability of each night of the stay in `startsIn` days, as the calendar shows it to `token`, or to no one. */
  async function available(listingId: string, startsIn: number, nights: number, token?: string): Promise<boolean[]> {
    const reading = await request(
      'GET',
      `/listings/${listingId}/calendar?from=${daysFromToday(startsIn)}&to=${daysFromToday(startsIn + nights)}`,
      { token },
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

  /** Moves a hold's time to the past, as if its time had run out. */
  function lapse(holdId: string): void {
    const database = new DatabaseSync(databasePath);
    try {
      database
        .prepare('UPDATE holds SET expires_at = ? WHERE id = ?')
        .run(new Date(Date.now() - 1000).toISOString(), holdId);
    } finally {
      database.close();
    }
  }

  describe('holding a stay', () => {
    it('answers the id of a hold, which the traveller lists with its stay and when it ends', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      const id = await heldStay(token, listing, { startsIn: 10, nights: 3 });

      const holds = await mine(token);
      expect(holds).toEqual([
        {
          id,
          listingId: listing,
          checkIn: daysFromToday(10),
          checkOut: daysFromToday(13),
          guests: 2,
          expiresAt: expect.any(String),
        },
      ]);
    });

    it('lasts the default number of seconds when the application is not given one', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      const before = Date.now();
      await heldStay(token, listing);
      const expires = Date.parse((await mine(token))[0].expiresAt);
      expect(expires).toBeGreaterThanOrEqual(before + DEFAULT_HOLD_TTL_SECONDS * 1000);
      expect(expires).toBeLessThanOrEqual(Date.now() + DEFAULT_HOLD_TTL_SECONDS * 1000);
    });

    it('lasts the number of seconds the application is started with', async () => {
      await start({ holdTtlSeconds: 60 });
      const listing = await listingIn(await host());
      const token = await traveller();
      const before = Date.now();
      await heldStay(token, listing);
      const expires = Date.parse((await mine(token))[0].expiresAt);
      expect(expires).toBeGreaterThanOrEqual(before + 60_000);
      expect(expires).toBeLessThanOrEqual(Date.now() + 60_000);
    });

    it('reads its time from HOLD_TTL_SECONDS when the application is not given one', async () => {
      const previous = process.env.HOLD_TTL_SECONDS;
      process.env.HOLD_TTL_SECONDS = '120';
      try {
        await start();
      } finally {
        if (previous === undefined) {
          delete process.env.HOLD_TTL_SECONDS;
        } else {
          process.env.HOLD_TTL_SECONDS = previous;
        }
      }
      const listing = await listingIn(await host());
      const token = await traveller();
      const before = Date.now();
      await heldStay(token, listing);
      const expires = Date.parse((await mine(token))[0].expiresAt);
      expect(expires).toBeGreaterThanOrEqual(before + 120_000);
      expect(expires).toBeLessThanOrEqual(Date.now() + 120_000);
    });

    it('is refused without a signed-in account, with 401', async () => {
      await start();
      const listing = await listingIn(await host());
      expect((await holdStay(undefined, listing)).status).toBe(401);
    });

    it('is refused for a listing the traveller cannot see, with 404', async () => {
      await start();
      const hostToken = await host();
      const created = await request('POST', '/listings', { token: hostToken, body: DESCRIPTION });
      expect((await holdStay(await traveller(), created.body.id)).status).toBe(404);
      expect((await holdStay(await traveller(), 'no-such-listing')).status).toBe(404);
    });

    it('is refused for their own listing, with 403', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken);
      expect((await holdStay(hostToken, listing)).status).toBe(403);
    });

    it('is refused for a stay the listing does not take, as a quote refuses it', async () => {
      await start();
      const listing = await listingIn(await host(), { capacity: 2 });
      const token = await traveller();
      expect((await holdStay(token, listing, { guests: 3 })).status).toBe(422);
      expect((await holdStay(token, listing, { nights: 0 })).status).toBe(422);
      expect((await request('POST', '/holds', { token, body: { listingId: listing } })).status).toBe(400);
    });

    it('is refused for a night that is blocked, booked, or already held, with 409', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken);
      await request('POST', `/listings/${listing}/block`, {
        token: hostToken,
        body: { from: daysFromToday(20), to: daysFromToday(21) },
      });
      const token = await traveller();
      expect((await holdStay(token, listing, { startsIn: 19, nights: 2 })).status).toBe(409);

      expect((await bookStay(await traveller(), listing, { startsIn: 30 })).status).toBe(201);
      expect((await holdStay(token, listing, { startsIn: 29, nights: 2 })).status).toBe(409);

      await heldStay(await traveller(), listing, { startsIn: 40 });
      expect((await holdStay(token, listing, { startsIn: 39, nights: 2 })).status).toBe(409);
    });

    it('is refused for nights the traveller already holds, with 409', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      await heldStay(token, listing, { startsIn: 10, nights: 3 });
      expect((await holdStay(token, listing, { startsIn: 12, nights: 2 })).status).toBe(409);
    });

    it('takes at most three stays at a time, and a fourth is refused until one ends', async () => {
      expect(MAX_HOLDS_PER_TRAVELLER).toBe(3);
      await start();
      const hostToken = await host();
      const token = await traveller();
      const first = await heldStay(token, await listingIn(hostToken));
      await heldStay(token, await listingIn(hostToken));
      await heldStay(token, await listingIn(hostToken));

      const fourth = await listingIn(hostToken);
      expect((await holdStay(token, fourth)).status).toBe(409);

      expect((await request('POST', `/holds/${first}/release`, { token })).status).toBe(200);
      expect((await holdStay(token, fourth)).status).toBe(201);
    });

    it('does not count another traveller’s holds against this one', async () => {
      await start();
      const hostToken = await host();
      const other = await traveller();
      for (let index = 0; index < MAX_HOLDS_PER_TRAVELLER; index++) {
        await heldStay(other, await listingIn(hostToken));
      }
      expect((await holdStay(await traveller(), await listingIn(hostToken))).status).toBe(201);
    });
  });

  describe('what a hold takes from everyone else', () => {
    it('refuses another traveller a quote for the held nights, and frees the nights beside them', async () => {
      await start();
      const listing = await listingIn(await host());
      await heldStay(await traveller(), listing, { startsIn: 10, nights: 3 });

      const other = await traveller();
      expect(
        (await request('POST', '/quotes', { token: other, body: stay(listing, { startsIn: 10, nights: 3 }) })).status,
      ).toBe(409);
      expect(
        (await request('POST', '/quotes', { token: other, body: stay(listing, { startsIn: 13, nights: 2 }) })).status,
      ).toBe(201);
    });

    it('refuses another traveller a booking made on a quote given before the hold', async () => {
      await start();
      const listing = await listingIn(await host());
      const other = await traveller();
      const quoteId = await quoteFor(other, stay(listing, { startsIn: 10, nights: 3 }));
      await heldStay(await traveller(), listing, { startsIn: 11, nights: 1 });

      expect((await request('POST', '/bookings', { token: other, body: { quoteId } })).status).toBe(409);
    });

    it('shows the held nights as unavailable in the calendar, whoever asks', async () => {
      await start();
      const listing = await listingIn(await host());
      await heldStay(await traveller(), listing, { startsIn: 10, nights: 2 });

      expect(await available(listing, 9, 4)).toEqual([true, false, false, true]);
      // The holder sees their own nights taken too: the calendar takes them whoever asks.
      expect(await available(listing, 9, 4, await traveller())).toEqual([true, false, false, true]);
    });

    it('leaves the listing out of a search for the held nights', async () => {
      await start();
      const listing = await listingIn(await host());
      await heldStay(await traveller(), listing, { startsIn: 10, nights: 3 });

      expect((await searchFor(10, 13)).map(found => found.id)).not.toContain(listing);
      expect((await searchFor(13, 15)).map(found => found.id)).toContain(listing);
    });

    it('refuses the host a block over held nights, and frees them once the hold is released', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken);
      const token = await traveller();
      const id = await heldStay(token, listing, { startsIn: 10, nights: 2 });
      const block = { from: daysFromToday(10), to: daysFromToday(12) };

      expect((await request('POST', `/listings/${listing}/block`, { token: hostToken, body: block })).status).toBe(409);
      expect((await request('POST', `/listings/${listing}/unblock`, { token: hostToken, body: block })).status).toBe(
        200,
      );

      await request('POST', `/holds/${id}/release`, { token });
      expect((await request('POST', `/listings/${listing}/block`, { token: hostToken, body: block })).status).toBe(200);
    });
  });

  describe('booking the held nights', () => {
    it('lets the traveller who holds them quote and book them, and uses the hold up', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      await heldStay(token, listing, { startsIn: 10, nights: 3 });

      const booked = await bookStay(token, listing, { startsIn: 10, nights: 3 });
      expect(booked.status).toBe(201);
      expect(await mine(token)).toEqual([]);

      // The nights are booked now, so nobody else can take them.
      const other = await traveller();
      expect(
        (await request('POST', '/quotes', { token: other, body: stay(listing, { startsIn: 10, nights: 3 }) })).status,
      ).toBe(409);
    });

    it('ends whole when a booking shares one of its nights, and another hold of the traveller stays', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      await heldStay(token, listing, { startsIn: 10, nights: 2 });
      const elsewhere = await heldStay(token, listing, { startsIn: 30, nights: 2 });

      expect((await bookStay(token, listing, { startsIn: 11, nights: 1 })).status).toBe(201);
      expect((await mine(token)).map(hold => hold.id)).toEqual([elsewhere]);
    });

    it('does not use up a hold that shares no night with the booking', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      const id = await heldStay(token, listing, { startsIn: 10, nights: 2 });

      expect((await bookStay(token, listing, { startsIn: 20, nights: 2 })).status).toBe(201);
      expect((await mine(token)).map(hold => hold.id)).toEqual([id]);
    });

    it('lets the holder book on a quote given before the hold was made', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      const quoteId = await quoteFor(token, stay(listing, { startsIn: 10, nights: 2 }));
      await heldStay(token, listing, { startsIn: 10, nights: 2 });

      expect((await request('POST', '/bookings', { token, body: { quoteId } })).status).toBe(201);
    });

    it('lets the holder change a booking’s dates onto their own held nights, which uses the hold up', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      const booked = await bookStay(token, listing, { startsIn: 10, nights: 2 });
      const bookingId = booked.body.id as string;
      await heldStay(token, listing, { startsIn: 20, nights: 2 });

      const moved = await request('POST', `/bookings/${bookingId}/change-dates`, {
        token,
        body: { checkIn: daysFromToday(20), checkOut: daysFromToday(22) },
      });
      expect(moved.status).toBe(200);
      expect(await mine(token)).toEqual([]);
    });

    it('refuses another traveller a change of dates onto held nights', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      const booked = await bookStay(token, listing, { startsIn: 10, nights: 2 });
      await heldStay(await traveller(), listing, { startsIn: 20, nights: 2 });

      const moved = await request('POST', `/bookings/${booked.body.id}/change-dates`, {
        token,
        body: { checkIn: daysFromToday(20), checkOut: daysFromToday(22) },
      });
      expect(moved.status).toBe(409);
    });
  });

  describe('ending a hold', () => {
    it('is released by its traveller, and its nights are free again at once', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      const id = await heldStay(token, listing, { startsIn: 10, nights: 2 });

      expect((await request('POST', `/holds/${id}/release`, { token })).status).toBe(200);
      expect(await mine(token)).toEqual([]);
      expect(await available(listing, 10, 2)).toEqual([true, true]);
      expect((await bookStay(await traveller(), listing, { startsIn: 10, nights: 2 })).status).toBe(201);
    });

    it('cannot be released by anyone else, and a released hold is gone: both are 404', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      const id = await heldStay(token, listing);

      expect((await request('POST', `/holds/${id}/release`, { token: await traveller() })).status).toBe(404);
      expect((await mine(token)).map(hold => hold.id)).toEqual([id]);

      expect((await request('POST', `/holds/${id}/release`, { token })).status).toBe(200);
      expect((await request('POST', `/holds/${id}/release`, { token })).status).toBe(404);
    });

    it('is refused without a signed-in account, with 401', async () => {
      await start();
      const listing = await listingIn(await host());
      const id = await heldStay(await traveller(), listing);
      expect((await request('POST', `/holds/${id}/release`)).status).toBe(401);
      expect((await request('GET', '/holds/mine')).status).toBe(401);
    });

    it('ends when its time has passed, freeing its nights without anyone acting, and is gone from the list', async () => {
      await start();
      const listing = await listingIn(await host());
      const token = await traveller();
      const id = await heldStay(token, listing, { startsIn: 10, nights: 2 });
      lapse(id);

      expect(await mine(token)).toEqual([]);
      expect(await available(listing, 10, 2)).toEqual([true, true]);
      expect((await bookStay(await traveller(), listing, { startsIn: 10, nights: 2 })).status).toBe(201);
      expect((await request('POST', `/holds/${id}/release`, { token })).status).toBe(404);
    });

    it('does not let a lapsed hold count against the traveller’s three stays', async () => {
      await start();
      const hostToken = await host();
      const token = await traveller();
      const lapsed = await heldStay(token, await listingIn(hostToken));
      await heldStay(token, await listingIn(hostToken));
      await heldStay(token, await listingIn(hostToken));
      lapse(lapsed);

      expect((await holdStay(token, await listingIn(hostToken))).status).toBe(201);
    });
  });
});
