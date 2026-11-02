import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';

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

/** The house rules of a listing nobody has declared them for. */
const UNDECLARED_HOUSE_RULES = {
  pets: false,
  smoking: false,
  events: false,
  checkInFrom: '15:00',
  checkOutBefore: '11:00',
};

const DAY_MS = 86_400_000;

/** The date `days` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
function daysFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('booking a quote', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;
  let running: Application[] = [];

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-bookings-'));
    databasePath = join(folder, 'openstay.db');
  });

  afterEach(async () => {
    for (const started of running) {
      await started.stop();
    }
    running = [];
    app = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  /** Starts an application on the shared file. The first one started is the one the tests call by default. */
  async function start(): Promise<Application> {
    const started = await createApplication({ databasePath });
    await started.start(0);
    running.push(started);
    app ??= started;
    return started;
  }

  async function request(
    method: string,
    path: string,
    { body, token, headers = {} }: { body?: unknown; token?: string; headers?: Record<string, string> } = {},
    at: Application = app!,
  ): Promise<Reply> {
    const sent: Record<string, string> = { ...headers };
    if (body !== undefined) {
      sent['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      sent.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${at.address}/${at.apiPrefix}${path}`, {
      method,
      headers: sent,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  /** Signs up an account with these roles and returns a token for it. */
  async function accountWith(email: string, roles: string[]): Promise<string> {
    const signedUp = await request('POST', '/accounts', {
      body: { email, password: 'correct horse', roles },
    });
    expect(signedUp.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }

  // Each call signs up a new account, so a test may ask for as many as it needs.
  let accountCount = 0;
  const host = () => accountWith(`host${++accountCount}@example.com`, ['host']);
  const traveller = () => accountWith(`trav${++accountCount}@example.com`, ['traveller']);

  /** Creates a listing for `token`, publishes it, and returns its id. */
  async function publishedListing(
    token: string,
    overrides: Record<string, unknown> = {},
    touristTax?: number,
  ): Promise<string> {
    const created = await request('POST', '/listings', { token, body: { ...DESCRIPTION, ...overrides } });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    if (touristTax !== undefined) {
      expect(
        (await request('PUT', `/listings/${id}/tourist-tax`, { token, body: { perGuestPerNight: touristTax } })).status,
      ).toBe(200);
    }
    return id;
  }

  /** A stay of `nights` nights starting `startsIn` days from today. */
  const stay = (listingId: string, { startsIn = 10, nights = 3, guests = 2 } = {}) => ({
    listingId,
    checkIn: daysFromToday(startsIn),
    checkOut: daysFromToday(startsIn + nights),
    guests,
  });

  /** Asks for a quote for a stay and returns its id. */
  async function quoteFor(token: string, body: Record<string, unknown>, at?: Application): Promise<string> {
    const asked = await request('POST', '/quotes', { token, body }, at);
    expect(asked.status).toBe(201);
    return asked.body.id as string;
  }

  const book = (token: string | undefined, body: unknown, headers?: Record<string, string>, at?: Application) =>
    request('POST', '/bookings', { token, body, headers }, at);

  /** Books the stay for `token` and returns the booking's id. */
  async function bookedStay(token: string, listingId: string, options?: { startsIn?: number; nights?: number }) {
    const quoteId = await quoteFor(token, stay(listingId, options));
    const booked = await book(token, { quoteId });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  /** Sets a quote's validity to a moment in the past, as if its time had run out. */
  function expireQuote(quoteId: string): void {
    const database = new DatabaseSync(databasePath);
    try {
      database
        .prepare('UPDATE quotes SET valid_until = ? WHERE id = ?')
        .run(new Date(Date.now() - 1000).toISOString(), quoteId);
    } finally {
      database.close();
    }
  }

  describe('confirming a booking', () => {
    it('answers 201 with only the id, and the booking reads back confirmed with what the quote showed', async () => {
      await start();
      const listing = await publishedListing(await host(), {}, 300);
      const token = await traveller();
      const quoteId = await quoteFor(token, stay(listing, { nights: 3, guests: 2 }));
      const quote = (await request('GET', `/quotes/${quoteId}`, { token })).body;

      const booked = await book(token, { quoteId });
      expect(booked.status).toBe(201);
      expect(Object.keys(booked.body)).toEqual(['id']);

      const read = await request('GET', `/bookings/${booked.body.id}`, { token });
      expect(read.status).toBe(200);
      expect(read.body).toEqual({
        id: booked.body.id,
        listingId: listing,
        travellerId: expect.any(String),
        hostId: expect.any(String),
        checkIn: quote.checkIn,
        checkOut: quote.checkOut,
        guests: 2,
        lines: quote.lines,
        total: quote.total,
        cancellationPolicy: 'moderate',
        houseRules: UNDECLARED_HOUSE_RULES,
        status: 'confirmed',
        contact: { email: expect.any(String) },
        payment: {
          status: 'due',
          amount: quote.total,
          fee: 0,
          refunded: 0,
          verified: false,
          disputed: false,
          dueBy: expect.any(String),
        },
      });
      expect(read.body.lines).toEqual([
        { label: 'Nights', for: 'host', amount: 36000 },
        { label: 'Cleaning fee', for: 'host', amount: 2500 },
        { label: 'Tourist tax', for: 'external', amount: 1800 },
        { label: 'Platform share', for: 'platform', amount: 0 },
      ]);
      expect(read.body.total).toBe(40300);
    });

    it('names the traveller who booked and the host of the listing', async () => {
      await start();
      const hostToken = await host();
      const listing = await publishedListing(hostToken);
      const token = await traveller();
      const id = await bookedStay(token, listing);
      const read = (await request('GET', `/bookings/${id}`, { token })).body;
      const whoami = (await request('GET', '/accounts/me', { token })).body;
      const hostWhoami = (await request('GET', '/accounts/me', { token: hostToken })).body;
      expect(read.travellerId).toBe(whoami.id);
      expect(read.hostId).toBe(hostWhoami.id);
    });

    it('keeps the booking as it was when the listing changes afterwards', async () => {
      await start();
      const token = await host();
      const listing = await publishedListing(token, {}, 300);
      const guest = await traveller();
      const id = await bookedStay(guest, listing, { nights: 3 });
      const before = (await request('GET', `/bookings/${id}`, { token: guest })).body;

      await request('PUT', `/listings/${listing}`, {
        token,
        body: { ...DESCRIPTION, nightlyPrice: 20000, cleaningFee: 9000, cancellationPolicy: 'strict' },
      });
      await request('PUT', `/listings/${listing}/tourist-tax`, { token, body: { perGuestPerNight: 999 } });
      await request('POST', `/listings/${listing}/suspend`, { token });

      expect((await request('GET', `/bookings/${id}`, { token: guest })).body).toEqual(before);
    });

    it('keeps the booking after a restart on the same file', async () => {
      await start();
      const listing = await publishedListing(await host());
      const guest = await traveller();
      const id = await bookedStay(guest, listing);
      await app!.stop();
      running = running.filter(started => started !== app);
      app = undefined;

      await start();
      expect((await request('GET', `/bookings/${id}`, { token: guest })).status).toBe(200);
    });
  });

  describe('when a booking is refused', () => {
    it('refuses a quote that is someone else’s, with 404', async () => {
      await start();
      const listing = await publishedListing(await host());
      const quoteId = await quoteFor(await traveller(), stay(listing));
      expect((await book(await traveller(), { quoteId })).status).toBe(404);
    });

    it('refuses a quote that does not exist, with 404', async () => {
      await start();
      expect((await book(await traveller(), { quoteId: 'no-such-quote' })).status).toBe(404);
    });

    it('refuses a quote that is no longer valid, with 409', async () => {
      await start();
      const listing = await publishedListing(await host());
      const token = await traveller();
      const quoteId = await quoteFor(token, stay(listing));
      expireQuote(quoteId);
      expect((await book(token, { quoteId })).status).toBe(409);
    });

    it('refuses a listing that is suspended or archived since the quote, with 409', async () => {
      await start();
      const token = await host();
      const suspended = await publishedListing(token);
      const archived = await publishedListing(token);
      const guest = await traveller();
      const suspendedQuote = await quoteFor(guest, stay(suspended));
      const archivedQuote = await quoteFor(guest, stay(archived));
      await request('POST', `/listings/${suspended}/suspend`, { token });
      await request('POST', `/listings/${archived}/archive`, { token });

      expect((await book(guest, { quoteId: suspendedQuote })).status).toBe(409);
      expect((await book(guest, { quoteId: archivedQuote })).status).toBe(409);
    });

    it('refuses a night taken by another booking since the quote was given, with 409', async () => {
      await start();
      const listing = await publishedListing(await host());
      const first = await traveller();
      const second = await traveller();
      const firstQuote = await quoteFor(first, stay(listing, { startsIn: 10, nights: 3 }));
      const secondQuote = await quoteFor(second, stay(listing, { startsIn: 10, nights: 3 }));

      expect((await book(first, { quoteId: firstQuote })).status).toBe(201);
      expect((await book(second, { quoteId: secondQuote })).status).toBe(409);
    });

    it('refuses a night blocked by the host since the quote was given, with 409', async () => {
      await start();
      const token = await host();
      const listing = await publishedListing(token);
      const guest = await traveller();
      const quoteId = await quoteFor(guest, stay(listing, { startsIn: 10, nights: 3 }));
      await request('POST', `/listings/${listing}/block`, {
        token,
        body: { from: daysFromToday(11), to: daysFromToday(12) },
      });
      expect((await book(guest, { quoteId })).status).toBe(409);
    });

    it('refuses no sign-in with 401, and a token that proves nothing with 401', async () => {
      await start();
      const listing = await publishedListing(await host());
      const token = await traveller();
      const quoteId = await quoteFor(token, stay(listing));
      expect((await book(undefined, { quoteId })).status).toBe(401);
      expect((await book('not-a-real-token', { quoteId })).status).toBe(401);
    });

    it('refuses a body without a quoteId, or not an object, with 400', async () => {
      await start();
      const token = await traveller();
      expect((await book(token, {})).status).toBe(400);
      expect((await book(token, { quoteId: 7 })).status).toBe(400);
      expect((await book(token, ['not', 'an', 'object'])).status).toBe(400);
      expect((await request('POST', '/bookings', { token })).status).toBe(400);
    });

    it('refuses a second booking of the same quote without a key, since its nights are now held, with 409', async () => {
      await start();
      const listing = await publishedListing(await host());
      const token = await traveller();
      const quoteId = await quoteFor(token, stay(listing));
      expect((await book(token, { quoteId })).status).toBe(201);
      expect((await book(token, { quoteId })).status).toBe(409);
    });
  });

  describe('never the same night twice', () => {
    it('confirms exactly one of many travellers asking for the same nights at the same moment', async () => {
      await start();
      const listing = await publishedListing(await host());
      const travellers = await Promise.all(Array.from({ length: 8 }, () => traveller()));
      const quotes = await Promise.all(travellers.map(token => quoteFor(token, stay(listing, { nights: 4 }))));

      const replies = await Promise.all(travellers.map((token, index) => book(token, { quoteId: quotes[index] })));
      const statuses = replies.map(reply => reply.status).sort();
      expect(statuses).toEqual([201, 409, 409, 409, 409, 409, 409, 409]);
    });

    it('confirms exactly one when several servers share the same file', async () => {
      await start();
      const other = await start();
      const listing = await publishedListing(await host());
      const travellers = await Promise.all(Array.from({ length: 6 }, () => traveller()));
      const quotes = await Promise.all(travellers.map(token => quoteFor(token, stay(listing, { nights: 2 }))));

      const replies = await Promise.all(
        travellers.map((token, index) => book(token, { quoteId: quotes[index] }, undefined, index % 2 ? other : app!)),
      );
      expect(replies.filter(reply => reply.status === 201)).toHaveLength(1);
      expect(replies.filter(reply => reply.status === 409)).toHaveLength(5);
    });

    it('refuses stays that share a night, and accepts stays that only meet at checkout', async () => {
      await start();
      const listing = await publishedListing(await host());
      // Both quotes are given while the nights are still free, so the refusal comes at booking.
      const overlappingGuest = await traveller();
      const overlapping = await quoteFor(overlappingGuest, stay(listing, { startsIn: 12, nights: 2 }));
      const afterGuest = await traveller();
      const afterCheckout = await quoteFor(afterGuest, stay(listing, { startsIn: 13, nights: 2 }));

      await bookedStay(await traveller(), listing, { startsIn: 10, nights: 3 }); // nights 10, 11, 12
      expect((await book(overlappingGuest, { quoteId: overlapping })).status).toBe(409);
      expect((await book(afterGuest, { quoteId: afterCheckout })).status).toBe(201);
    });
  });

  describe('the same booking sent twice', () => {
    it('answers the id of the earlier booking when the same key is sent again by the same traveller', async () => {
      await start();
      const listing = await publishedListing(await host());
      const token = await traveller();
      const quoteId = await quoteFor(token, stay(listing));
      const headers = { 'Idempotency-Key': 'trip-42' };

      const first = await book(token, { quoteId }, headers);
      const again = await book(token, { quoteId }, headers);
      expect(first.status).toBe(201);
      expect(again.status).toBe(201);
      expect(again.body).toEqual({ id: first.body.id });
      expect((await request('GET', '/bookings/mine', { token })).body).toHaveLength(1);
    });

    it('still answers the earlier id after its nights are booked by it, not refused', async () => {
      await start();
      const listing = await publishedListing(await host());
      const token = await traveller();
      const quoteId = await quoteFor(token, stay(listing));
      const first = await book(token, { quoteId }, { 'Idempotency-Key': 'once' });
      const again = await book(token, { quoteId }, { 'Idempotency-Key': 'once' });
      expect(again).toEqual({ status: 201, body: { id: first.body.id } });
    });

    it('makes a new booking for another traveller who uses the same key', async () => {
      await start();
      const listing = await publishedListing(await host());
      const mine = await traveller();
      const theirs = await traveller();
      const firstId = await bookedStay(mine, listing, { startsIn: 10, nights: 2 });
      const theirQuote = await quoteFor(theirs, stay(listing, { startsIn: 20, nights: 2 }));

      const booked = await book(theirs, { quoteId: theirQuote }, { 'Idempotency-Key': 'shared-key' });
      expect(booked.status).toBe(201);
      expect(booked.body.id).not.toBe(firstId);
    });

    it('answers 400 for a key that is blank or too long', async () => {
      await start();
      const listing = await publishedListing(await host());
      const token = await traveller();
      const quoteId = await quoteFor(token, stay(listing));
      expect((await book(token, { quoteId }, { 'Idempotency-Key': '   ' })).status).toBe(400);
      expect((await book(token, { quoteId }, { 'Idempotency-Key': 'k'.repeat(256) })).status).toBe(400);
      expect((await request('GET', '/bookings/mine', { token })).body).toEqual([]);
    });
  });

  describe('booked nights are taken', () => {
    it('shows the booked nights as unavailable on the calendar', async () => {
      await start();
      const listing = await publishedListing(await host());
      await bookedStay(await traveller(), listing, { startsIn: 10, nights: 2 }); // nights 10 and 11
      const reading = await request(
        'GET',
        `/listings/${listing}/calendar?from=${daysFromToday(9)}&to=${daysFromToday(13)}`,
      );
      const unavailable = (reading.body as { date: string; available: boolean }[])
        .filter(night => !night.available)
        .map(night => night.date);
      expect(unavailable).toEqual([daysFromToday(10), daysFromToday(11)]);
    });

    it('leaves a booked listing out of a search for any of its booked nights, and finds it for others', async () => {
      await start();
      const city = `Porto-${++accountCount}`;
      const listing = await publishedListing(await host(), { city });
      await bookedStay(await traveller(), listing, { startsIn: 10, nights: 2 });

      const search = (checkIn: string, checkOut: string) =>
        request('GET', `/listings?city=${city}&checkIn=${checkIn}&checkOut=${checkOut}`);
      expect((await search(daysFromToday(10), daysFromToday(11))).body.map((l: { id: string }) => l.id)).toEqual([]);
      expect((await search(daysFromToday(9), daysFromToday(11))).body).toEqual([]);
      expect((await search(daysFromToday(20), daysFromToday(21))).body.map((l: { id: string }) => l.id)).toEqual([
        listing,
      ]);
    });

    it('gives no quote for a stay that holds a booked night', async () => {
      await start();
      const listing = await publishedListing(await host());
      await bookedStay(await traveller(), listing, { startsIn: 10, nights: 3 });
      const asked = await request('POST', '/quotes', {
        token: await traveller(),
        body: stay(listing, { startsIn: 11 }),
      });
      expect(asked.status).toBe(409);
    });

    it('refuses the host blocking a booked night, and blocks nothing of the range', async () => {
      await start();
      const token = await host();
      const listing = await publishedListing(token);
      await bookedStay(await traveller(), listing, { startsIn: 10, nights: 1 }); // night 10

      const refused = await request('POST', `/listings/${listing}/block`, {
        token,
        body: { from: daysFromToday(9), to: daysFromToday(12) },
      });
      expect(refused.status).toBe(409);

      const reading = await request(
        'GET',
        `/listings/${listing}/calendar?from=${daysFromToday(9)}&to=${daysFromToday(12)}`,
        { token },
      );
      expect(reading.body.map((night: { available: boolean }) => night.available)).toEqual([true, false, true]);
    });

    it('lets the host block nights that no booking holds', async () => {
      await start();
      const token = await host();
      const listing = await publishedListing(token);
      await bookedStay(await traveller(), listing, { startsIn: 10, nights: 1 });
      const blocked = await request('POST', `/listings/${listing}/block`, {
        token,
        body: { from: daysFromToday(11), to: daysFromToday(13) },
      });
      expect(blocked.status).toBe(200);
    });
  });

  describe('who sees a booking', () => {
    it('lists the traveller’s own bookings, the most recently made first', async () => {
      await start();
      const listing = await publishedListing(await host());
      const token = await traveller();
      const first = await bookedStay(token, listing, { startsIn: 10, nights: 1 });
      const second = await bookedStay(token, listing, { startsIn: 20, nights: 1 });
      const third = await bookedStay(token, listing, { startsIn: 30, nights: 1 });
      const mine = (await request('GET', '/bookings/mine', { token })).body as { id: string }[];
      expect(mine.map(booking => booking.id)).toEqual([third, second, first]);
    });

    it('does not list other travellers’ bookings to a traveller', async () => {
      await start();
      const listing = await publishedListing(await host());
      await bookedStay(await traveller(), listing);
      expect((await request('GET', '/bookings/mine', { token: await traveller() })).body).toEqual([]);
    });

    it('lets the host of the listing list its bookings, the most recently made first', async () => {
      await start();
      const hostToken = await host();
      const listing = await publishedListing(hostToken);
      const other = await publishedListing(hostToken);
      const first = await bookedStay(await traveller(), listing, { startsIn: 10, nights: 1 });
      await bookedStay(await traveller(), other, { startsIn: 10, nights: 1 });
      const second = await bookedStay(await traveller(), listing, { startsIn: 20, nights: 1 });

      const listed = await request('GET', `/listings/${listing}/bookings`, { token: hostToken });
      expect(listed.status).toBe(200);
      expect((listed.body as { id: string }[]).map(booking => booking.id)).toEqual([second, first]);
    });

    it('lets the host read one of its bookings, and the traveller who made it', async () => {
      await start();
      const hostToken = await host();
      const listing = await publishedListing(hostToken);
      const guest = await traveller();
      const id = await bookedStay(guest, listing);
      expect((await request('GET', `/bookings/${id}`, { token: hostToken })).status).toBe(200);
      expect((await request('GET', `/bookings/${id}`, { token: guest })).status).toBe(200);
    });

    it('hides a booking from anyone else, with 404', async () => {
      await start();
      const listing = await publishedListing(await host());
      const id = await bookedStay(await traveller(), listing);
      expect((await request('GET', `/bookings/${id}`, { token: await traveller() })).status).toBe(404);
      expect((await request('GET', `/bookings/${id}`, { token: await host() })).status).toBe(404);
      expect((await request('GET', '/bookings/no-such-booking', { token: await traveller() })).status).toBe(404);
    });

    it('refuses a listing’s bookings to anyone who is not its host, with 403, and to no one signed in with 401', async () => {
      await start();
      const listing = await publishedListing(await host());
      await bookedStay(await traveller(), listing);
      expect((await request('GET', `/listings/${listing}/bookings`, { token: await host() })).status).toBe(403);
      expect((await request('GET', `/listings/${listing}/bookings`, { token: await traveller() })).status).toBe(403);
      expect((await request('GET', `/listings/${listing}/bookings`)).status).toBe(401);
      expect((await request('GET', '/bookings/mine')).status).toBe(401);
      expect((await request('GET', '/listings/no-such-listing/bookings', { token: await host() })).status).toBe(404);
    });
  });
});
