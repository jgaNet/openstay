import { testDatabaseUrl } from '../testing/test-database';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
  body: any;
}

interface Signed {
  id: string;
  token: string;
}

const PASSWORD = 'correct horse';
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** `YYYY-MM-DD` for the day `days` after today, in UTC. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Waits past a request's time when it lasts one second. */
const pastOneSecond = () => new Promise(resolve => setTimeout(resolve, 1100));

describe('requests to book', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;
  let otherTraveller: Signed;

  async function start(options: { bookingRequestTtlSeconds?: number } = {}): Promise<Application> {
    const started = await createApplication({ databaseUrl: await testDatabaseUrl(), ...options });
    await started.start(0);
    return started;
  }

  async function send(method: string, path: string, body?: unknown, token?: string, headers?: Record<string, string>) {
    const sent: Record<string, string> = { ...headers };
    if (body !== undefined) {
      sent['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      sent.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app.address}/${app.apiPrefix}${path}`, {
      method,
      headers: sent,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined } as Reply;
  }

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  async function signInEveryone(): Promise<void> {
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    otherTraveller = await signIn('someone@example.com', ['traveller']);
  }

  /** A published listing of the host's, in `mode`: `instant` until the host says otherwise. */
  async function listing(mode: 'instant' | 'request' = 'request', signed: Signed = host): Promise<string> {
    const id = (await send('POST', '/listings', description, signed.token)).body.id;
    await send('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 300 }, signed.token);
    await send('PUT', `/listings/${id}/booking-mode`, { mode }, signed.token);
    await send('POST', `/listings/${id}/publish`, undefined, signed.token);
    return id;
  }

  const ask = (listingId: string, checkIn: string, checkOut: string, guests = 1, signed: Signed = traveller) =>
    send('POST', '/quotes', { listingId, checkIn, checkOut, guests }, signed.token);

  async function quoteFor(listingId: string, nights = 3, daysAhead = 10, signed: Signed = traveller): Promise<string> {
    const reply = await ask(listingId, dayFromToday(daysAhead), dayFromToday(daysAhead + nights), 2, signed);
    expect(reply.status).toBe(201);
    return reply.body.id;
  }

  const book = (quoteId: string, signed: Signed = traveller, key?: string) =>
    send('POST', '/bookings', { quoteId }, signed.token, key === undefined ? undefined : { 'idempotency-key': key });

  /** A request of the traveller's for `nights` nights from `daysAhead` days from today. */
  async function requestFor(
    listingId: string,
    nights = 3,
    daysAhead = 10,
    signed: Signed = traveller,
  ): Promise<string> {
    const reply = await book(await quoteFor(listingId, nights, daysAhead, signed), signed);
    expect(reply.status).toBe(201);
    return reply.body.id;
  }

  const read = (id: string, signed: Signed = traveller) => send('GET', `/bookings/${id}`, undefined, signed.token);
  const accept = (id: string, signed: Signed = host) => send('POST', `/bookings/${id}/accept`, undefined, signed.token);
  const decline = (id: string, signed: Signed = host) =>
    send('POST', `/bookings/${id}/decline`, undefined, signed.token);

  /** The listing's calendar, read by the traveller, for `daysAhead` to `daysAhead + nights` days from today. */
  const calendarOf = (listingId: string, nights = 3, daysAhead = 10) =>
    send(
      'GET',
      `/listings/${listingId}/calendar?from=${dayFromToday(daysAhead)}&to=${dayFromToday(daysAhead + nights)}`,
      undefined,
      traveller.token,
    );

  /** Whether a search for a stay of `nights` nights from `daysAhead` days from today finds the listing. */
  async function searchFinds(listingId: string, nights = 3, daysAhead = 10): Promise<boolean> {
    const checkIn = dayFromToday(daysAhead);
    const checkOut = dayFromToday(daysAhead + nights);
    const found = await send('GET', `/listings?city=Lisbon&guests=1&checkIn=${checkIn}&checkOut=${checkOut}`);
    return found.body.some((hit: { id: string }) => hit.id === listingId);
  }

  beforeEach(async () => {
    app = await start();
    await signInEveryone();
  });

  afterEach(async () => {
    await app.stop();
  });

  describe('making a request', () => {
    it('answers the id of the booking, and reads back as requested with the time it expires, every other field as the quote showed it', async () => {
      const listingId = await listing('request');
      const quoteId = await quoteFor(listingId, 3);
      const quote = (await send('GET', `/quotes/${quoteId}`, undefined, traveller.token)).body;
      const created = await book(quoteId);
      expect(created.status).toBe(201);
      expect(created.body).toEqual({ id: expect.any(String) });

      const current = await read(created.body.id);
      expect(current.status).toBe(200);
      expect(current.body).toEqual({
        id: created.body.id,
        listingId,
        travellerId: traveller.id,
        hostId: host.id,
        checkIn: quote.checkIn,
        checkOut: quote.checkOut,
        guests: 2,
        nightlyPrices: quote.nightlyPrices,
        lines: quote.lines,
        total: quote.total,
        cancellationPolicy: 'moderate',
        houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
        status: 'requested',
        payment: null,
        expiresAt: expect.any(String),
      });
    });

    it('expires a day after it is made when BOOKING_REQUEST_TTL_SECONDS is not set', async () => {
      const listingId = await listing('request');
      const before = Date.now();
      const id = await requestFor(listingId);
      const expiresAt = Date.parse((await read(id)).body.expiresAt);
      expect(expiresAt - before).toBeGreaterThanOrEqual(86400 * 1000);
      expect(expiresAt - before).toBeLessThanOrEqual(86400 * 1000 + 5000);
    });

    it('expires after the number of seconds the application is started with', async () => {
      await app.stop();
      app = await start({ bookingRequestTtlSeconds: 60 });
      await signInEveryone();

      const listingId = await listing('request');
      const before = Date.now();
      const id = await requestFor(listingId);
      const expiresAt = Date.parse((await read(id)).body.expiresAt);
      expect(expiresAt - before).toBeGreaterThanOrEqual(60 * 1000);
      expect(expiresAt - before).toBeLessThanOrEqual(60 * 1000 + 5000);
    });

    it('reads its expiry from BOOKING_REQUEST_TTL_SECONDS when the application is not given one', async () => {
      const saved = process.env.BOOKING_REQUEST_TTL_SECONDS;
      process.env.BOOKING_REQUEST_TTL_SECONDS = '120';
      try {
        await app.stop();
        app = await createApplication({ databaseUrl: await testDatabaseUrl() });
        await app.start(0);
        await signInEveryone();

        const listingId = await listing('request');
        const before = Date.now();
        const id = await requestFor(listingId);
        const expiresAt = Date.parse((await read(id)).body.expiresAt);
        expect(expiresAt - before).toBeGreaterThanOrEqual(120 * 1000);
        expect(expiresAt - before).toBeLessThanOrEqual(120 * 1000 + 5000);
      } finally {
        if (saved === undefined) {
          delete process.env.BOOKING_REQUEST_TTL_SECONDS;
        } else {
          process.env.BOOKING_REQUEST_TTL_SECONDS = saved;
        }
      }
    });

    it('refuses to start with a BOOKING_REQUEST_TTL_SECONDS that is not a whole number of seconds, at least 1', async () => {
      for (const bookingRequestTtlSeconds of [0, 1.5, NaN]) {
        await expect(
          createApplication({ databaseUrl: await testDatabaseUrl(), bookingRequestTtlSeconds }),
        ).rejects.toThrow('BOOKING_REQUEST_TTL_SECONDS');
      }
    });

    it('is made on a listing in request mode, while an instant listing still confirms the stay at once', async () => {
      const instant = await listing('instant');
      const created = await book(await quoteFor(instant, 2));
      const current = await read(created.body.id);
      expect(current.body.status).toBe('confirmed');
      expect(current.body).not.toHaveProperty('expiresAt');
    });

    it('answers the same request for the same idempotency key, and makes no new one', async () => {
      const listingId = await listing('request');
      const quoteId = await quoteFor(listingId);
      const first = await book(quoteId, traveller, 'trip-1');
      const again = await book(quoteId, traveller, 'trip-1');
      expect(again.status).toBe(201);
      expect(again.body.id).toBe(first.body.id);
    });
  });

  describe('holding its nights', () => {
    it('shows them unavailable in the calendar, and a search for them does not find the listing', async () => {
      const listingId = await listing('request');
      await requestFor(listingId, 3, 10);
      const days = (await calendarOf(listingId, 3, 10)).body;
      expect(days.map((day: { available: boolean }) => day.available)).toEqual([false, false, false]);
      expect(await searchFinds(listingId, 3, 10)).toBe(false);
      expect(await searchFinds(listingId, 2, 13)).toBe(true);
    });

    it('gives no quote for them to anyone, and a quote made before the request cannot be booked', async () => {
      const listingId = await listing('request');
      const earlier = await quoteFor(listingId, 3, 10, otherTraveller);
      await requestFor(listingId, 3, 10);

      expect((await ask(listingId, dayFromToday(10), dayFromToday(13), 1, otherTraveller)).status).toBe(409);
      expect((await book(earlier, otherTraveller)).status).toBe(409);
    });

    it('cannot be blocked by the host, and a block that covers one of them is refused whole', async () => {
      const listingId = await listing('request');
      await requestFor(listingId, 1, 11);
      const blocked = await send(
        'POST',
        `/listings/${listingId}/block`,
        { from: dayFromToday(10), to: dayFromToday(13) },
        host.token,
      );
      expect(blocked.status).toBe(409);
      expect((await calendarOf(listingId, 1, 10)).body[0].available).toBe(true);
    });

    it('stays held while the host has not decided, when the listing is suspended and its mode changed', async () => {
      const listingId = await listing('request');
      const id = await requestFor(listingId, 3, 10);
      await send('POST', `/listings/${listingId}/suspend`, undefined, host.token);
      await send('PUT', `/listings/${listingId}/booking-mode`, { mode: 'instant' }, host.token);
      expect((await read(id)).body.status).toBe('requested');
      expect(await searchFinds(listingId, 3, 10)).toBe(false);
    });
  });

  describe('the host decides', () => {
    it('accepts it, and the booking is confirmed, with no expiry, still holding its nights', async () => {
      const listingId = await listing('request');
      const id = await requestFor(listingId, 3, 10);
      const accepted = await accept(id);
      expect(accepted.status).toBe(200);
      expect(accepted.body.id).toBe(id);
      expect(accepted.body.status).toBe('confirmed');
      expect(accepted.body).not.toHaveProperty('expiresAt');

      expect((await read(id)).body.status).toBe('confirmed');
      expect((await calendarOf(listingId, 3, 10)).body.every((day: { available: boolean }) => !day.available)).toBe(
        true,
      );
    });

    it('declines it, and the booking is declined, with its nights free again', async () => {
      const listingId = await listing('request');
      const id = await requestFor(listingId, 3, 10);
      const declined = await decline(id);
      expect(declined.status).toBe(200);
      expect(declined.body.status).toBe('declined');
      expect(declined.body).not.toHaveProperty('expiresAt');

      expect((await read(id)).body.status).toBe('declined');
      expect((await calendarOf(listingId, 3, 10)).body.every((day: { available: boolean }) => day.available)).toBe(
        true,
      );
      expect(await searchFinds(listingId, 3, 10)).toBe(true);
    });

    it('frees the nights of a declined request for others: their quote and booking go through', async () => {
      const listingId = await listing('request');
      const id = await requestFor(listingId, 3, 10);
      await decline(id);
      const quoteId = await quoteFor(listingId, 3, 10, otherTraveller);
      expect((await book(quoteId, otherTraveller)).status).toBe(201);
    });

    it('is decided by its host only: the traveller is refused with 403, anyone else with 404, and no one signed in with 401', async () => {
      const listingId = await listing('request');
      const id = await requestFor(listingId, 3, 10);

      expect((await accept(id, traveller)).status).toBe(403);
      expect((await decline(id, traveller)).status).toBe(403);
      expect((await accept(id, otherHost)).status).toBe(404);
      expect((await decline(id, otherTraveller)).status).toBe(404);
      expect((await send('POST', `/bookings/${id}/accept`)).status).toBe(401);
      expect((await send('POST', `/bookings/${id}/decline`)).status).toBe(401);
      expect((await send('POST', '/bookings/no-such-booking/accept', undefined, host.token)).status).toBe(404);

      expect((await read(id)).body.status).toBe('requested');
    });

    it('decides a request once: after it is accepted or declined, a second decision is refused with 409', async () => {
      const listingId = await listing('request');
      const accepted = await requestFor(listingId, 2, 10);
      await accept(accepted);
      expect((await accept(accepted)).status).toBe(409);
      expect((await decline(accepted)).status).toBe(409);
      expect((await read(accepted)).body.status).toBe('confirmed');

      const declined = await requestFor(listingId, 2, 20);
      await decline(declined);
      expect((await accept(declined)).status).toBe(409);
      expect((await decline(declined)).status).toBe(409);
      expect((await read(declined)).body.status).toBe('declined');
    });

    it('refuses a decision on a stay that was confirmed at once, since there is no request to decide', async () => {
      const instant = await listing('instant');
      const { id } = (await book(await quoteFor(instant, 2))).body;
      expect((await accept(id)).status).toBe(409);
      expect((await decline(id)).status).toBe(409);
      expect((await read(id)).body.status).toBe('confirmed');
    });

    it('keeps the request a request when the host changes the listing to instant, and a stay asked for after follows the new mode', async () => {
      const listingId = await listing('request');
      const id = await requestFor(listingId, 2, 10);
      await send('PUT', `/listings/${listingId}/booking-mode`, { mode: 'instant' }, host.token);
      expect((await read(id)).body.status).toBe('requested');
      expect((await accept(id)).body.status).toBe('confirmed');

      const later = await book(await quoteFor(listingId, 2, 20));
      expect((await read(later.body.id)).body.status).toBe('confirmed');
    });

    it('is seen by the host in the bookings of the listing, as requested until decided', async () => {
      const listingId = await listing('request');
      const id = await requestFor(listingId, 2, 10);
      const listed = await send('GET', `/listings/${listingId}/bookings`, undefined, host.token);
      expect(listed.body.find((booking: { id: string }) => booking.id === id).status).toBe('requested');
    });
  });

  describe('when the host does not decide in time', () => {
    beforeEach(async () => {
      await app.stop();
      app = await start({ bookingRequestTtlSeconds: 1 });
      await signInEveryone();
    });

    it('expires on its own: it reads as expired with no expiry, and its nights are free again', async () => {
      const listingId = await listing('request');
      const id = await requestFor(listingId, 3, 10);
      expect((await calendarOf(listingId, 3, 10)).body.every((day: { available: boolean }) => !day.available)).toBe(
        true,
      );

      await pastOneSecond();

      const current = await read(id);
      expect(current.body.status).toBe('expired');
      expect(current.body).not.toHaveProperty('expiresAt');
      expect((await calendarOf(listingId, 3, 10)).body.every((day: { available: boolean }) => day.available)).toBe(
        true,
      );
      expect(await searchFinds(listingId, 3, 10)).toBe(true);
    });

    it('frees its nights for others: a quote and a booking of them go through, and the host may block them', async () => {
      const listingId = await listing('request');
      await requestFor(listingId, 3, 10);
      await pastOneSecond();

      const quoteId = await quoteFor(listingId, 3, 10, otherTraveller);
      expect((await book(quoteId, otherTraveller)).status).toBe(201);

      const otherListing = await listing('request');
      await requestFor(otherListing, 2, 10);
      await pastOneSecond();
      const blocked = await send(
        'POST',
        `/listings/${otherListing}/block`,
        { from: dayFromToday(10), to: dayFromToday(12) },
        host.token,
      );
      expect(blocked.status).toBe(204);
    });

    it('refuses to accept or decline it, with 409, once it has expired', async () => {
      const listingId = await listing('request');
      const id = await requestFor(listingId, 3, 10);
      await pastOneSecond();

      const accepted = await accept(id);
      expect(accepted.status).toBe(409);
      expect(accepted.body.error).toBe('the request has expired');
      expect((await decline(id)).status).toBe(409);
      expect((await read(id)).body.status).toBe('expired');
    });

    it('keeps a request decided in time as decided, once its time has passed', async () => {
      const listingId = await listing('request');
      const declined = await requestFor(listingId, 2, 10);
      await decline(declined);
      const accepted = await requestFor(listingId, 2, 20);
      await accept(accepted);
      await pastOneSecond();

      expect((await read(declined)).body.status).toBe('declined');
      expect((await read(accepted)).body.status).toBe('confirmed');
    });
  });
});
