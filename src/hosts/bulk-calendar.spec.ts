import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

const DAY_MS = 86_400_000;

/** The date `offset` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
function day(offset: number): string {
  return new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);
}

/** The nights the tests use are a few days ahead, so a quote or a booking for them is never for a past night. */
const at = (night: number) => day(30 + night);

describe('changing several calendars at once', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;
  let running: Application[] = [];

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-bulk-calendar-'));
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
    { body, token, via }: { body?: unknown; token?: string; via?: Application } = {},
  ): Promise<Reply> {
    const target = via ?? app!;
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${target.address}/${target.apiPrefix}${path}`, {
      method,
      headers,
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

  /** Creates a draft for `token` and returns its id. */
  async function createdId(token: string, overrides: Record<string, unknown> = {}): Promise<string> {
    const reply = await request('POST', '/listings', { token, body: { ...DESCRIPTION, ...overrides } });
    expect(reply.status).toBe(201);
    return reply.body.id as string;
  }

  /** Creates a listing for `token`, publishes it and returns its id. */
  async function publishedId(token: string, overrides: Record<string, unknown> = {}): Promise<string> {
    const id = await createdId(token, overrides);
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  const blockAll = (token: string | undefined, listingIds: unknown, from: string, to: string, via?: Application) =>
    request('POST', '/hosts/me/block', { token, body: { listingIds, from, to }, via });

  const seasonAll = (token: string | undefined, listingIds: unknown, from: string, to: string, nightlyPrice: number) =>
    request('POST', '/hosts/me/seasonal-prices', { token, body: { listingIds, from, to, nightlyPrice } });

  /** The nights from `from` up to `to` that cannot be booked, in date order. */
  async function unavailableNights(id: string, from: string, to: string): Promise<string[]> {
    const reply = await request('GET', `/listings/${id}/calendar?from=${from}&to=${to}`);
    expect(reply.status).toBe(200);
    return (reply.body as { date: string; available: boolean }[]).filter(n => !n.available).map(n => n.date);
  }

  /** The price of each night from `from` up to `to`, in date order, as a map from night to cents. */
  async function priceOf(id: string, from: string, to: string): Promise<Record<string, number>> {
    const reply = await request('GET', `/listings/${id}/prices?from=${from}&to=${to}`);
    expect(reply.status).toBe(200);
    return Object.fromEntries(
      (reply.body as { date: string; nightlyPrice: number }[]).map(n => [n.date, n.nightlyPrice]),
    );
  }

  /** Asks for a quote of a stay for `token` and returns its id, which must be given (201). */
  async function quoteFor(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
    const asked = await request('POST', '/quotes', { token, body: { listingId, checkIn, checkOut, guests: 2 } });
    expect(asked.status).toBe(201);
    return asked.body.id as string;
  }

  describe('blocking nights in several listings', () => {
    it('blocks the range in every listing named, and answers them in the order named', async () => {
      await start();
      const token = await host();
      const first = await publishedId(token);
      const second = await publishedId(token);

      const reply = await blockAll(token, [second, first], at(2), at(4));
      expect(reply.status).toBe(200);
      expect(reply.body.map((listing: { id: string }) => listing.id)).toEqual([second, first]);
      expect(await unavailableNights(first, at(0), at(6))).toEqual([at(2), at(3)]);
      expect(await unavailableNights(second, at(0), at(6))).toEqual([at(2), at(3)]);
    });

    it('leaves a listing that is not named as it was', async () => {
      await start();
      const token = await host();
      const named = await publishedId(token);
      const left = await publishedId(token);

      expect((await blockAll(token, [named], at(2), at(4))).status).toBe(200);
      expect(await unavailableNights(left, at(0), at(6))).toEqual([]);
    });

    it('keeps a night that is blocked twice blocked', async () => {
      await start();
      const token = await host();
      const first = await publishedId(token);
      const second = await publishedId(token);
      expect((await blockAll(token, [first], at(2), at(5))).status).toBe(200);

      expect((await blockAll(token, [first, second], at(3), at(5))).status).toBe(200);
      expect(await unavailableNights(first, at(0), at(6))).toEqual([at(2), at(3), at(4)]);
      expect(await unavailableNights(second, at(0), at(6))).toEqual([at(3), at(4)]);
    });

    it("refuses the whole when a listing is not the caller's, and changes none", async () => {
      await start();
      const token = await host();
      const own = await publishedId(token);
      const foreign = await publishedId(await host());

      const reply = await blockAll(token, [own, foreign], at(2), at(4));
      expect(reply.status).toBe(403);
      expect(await unavailableNights(own, at(0), at(6))).toEqual([]);
      expect(await unavailableNights(foreign, at(0), at(6))).toEqual([]);
    });

    it('refuses the whole when a listing the caller cannot see is named, with 404, and changes none', async () => {
      await start();
      const token = await host();
      const own = await publishedId(token);
      const unpublished = await createdId(await host());

      expect((await blockAll(token, [own, unpublished], at(2), at(4))).status).toBe(404);
      expect(await unavailableNights(own, at(0), at(6))).toEqual([]);
    });

    it('refuses the whole when a listing does not exist, with 404, and changes none', async () => {
      await start();
      const token = await host();
      const own = await publishedId(token);

      expect((await blockAll(token, [own, 'no-such-listing'], at(2), at(4))).status).toBe(404);
      expect(await unavailableNights(own, at(0), at(6))).toEqual([]);
    });

    it('refuses the whole when a listing is archived, with 409, and changes none', async () => {
      await start();
      const token = await host();
      const live = await publishedId(token);
      const archived = await publishedId(token);
      expect((await request('POST', `/listings/${archived}/archive`, { token })).status).toBe(200);

      expect((await blockAll(token, [live, archived], at(2), at(4))).status).toBe(409);
      expect(await unavailableNights(live, at(0), at(6))).toEqual([]);
    });

    it('refuses the whole when a night is booked in one listing, with 409, and changes none', async () => {
      await start();
      const token = await host();
      const free = await publishedId(token);
      const booked = await publishedId(token);
      const guest = await traveller();
      const quote = await quoteFor(guest, booked, at(2), at(3));
      expect((await request('POST', '/bookings', { token: guest, body: { quoteId: quote } })).status).toBe(201);

      expect((await blockAll(token, [free, booked], at(2), at(4))).status).toBe(409);
      expect(await unavailableNights(free, at(0), at(6))).toEqual([]);
      expect(await unavailableNights(booked, at(0), at(6))).toEqual([at(2)]);
    });

    it('refuses the whole when a night is requested in one listing, with 409, and changes none', async () => {
      await start();
      const token = await host();
      const free = await publishedId(token);
      const requested = await publishedId(token);
      expect(
        (await request('PUT', `/listings/${requested}/booking-mode`, { token, body: { mode: 'request' } })).status,
      ).toBe(200);
      const guest = await traveller();
      const quote = await quoteFor(guest, requested, at(2), at(3));
      expect((await request('POST', '/bookings', { token: guest, body: { quoteId: quote } })).status).toBe(201);

      expect((await blockAll(token, [free, requested], at(2), at(4))).status).toBe(409);
      expect(await unavailableNights(free, at(0), at(6))).toEqual([]);
    });

    it('refuses the whole when a night is held in one listing, with 409, and changes none', async () => {
      await start();
      const token = await host();
      const free = await publishedId(token);
      const held = await publishedId(token);
      const guest = await traveller();
      const hold = await request('POST', '/holds', {
        token: guest,
        body: { listingId: held, checkIn: at(2), checkOut: at(3), guests: 2 },
      });
      expect(hold.status).toBe(201);

      expect((await blockAll(token, [free, held], at(2), at(4))).status).toBe(409);
      expect(await unavailableNights(free, at(0), at(6))).toEqual([]);
    });

    it('refuses a range that is not one with 422, and changes none', async () => {
      await start();
      const token = await host();
      const own = await publishedId(token);

      expect((await blockAll(token, [own], at(4), at(2))).status).toBe(422);
      expect((await blockAll(token, [own], 'tomorrow', at(2))).status).toBe(422);
      expect(await unavailableNights(own, at(0), at(6))).toEqual([]);
    });

    it('is refused without a signed-in host, with 401', async () => {
      await start();
      const own = await publishedId(await host());

      expect((await blockAll(undefined, [own], at(2), at(4))).status).toBe(401);
      expect(await unavailableNights(own, at(0), at(6))).toEqual([]);
    });
  });

  describe('the listings a bulk change names', () => {
    it('are required', async () => {
      await start();
      const token = await host();
      const reply = await request('POST', '/hosts/me/block', { token, body: { from: at(2), to: at(4) } });
      expect(reply.status).toBe(400);
    });

    it('must be a list of listing ids', async () => {
      await start();
      const token = await host();
      expect((await blockAll(token, 'listing', at(2), at(4))).status).toBe(400);
      expect((await blockAll(token, [1], at(2), at(4))).status).toBe(400);
      expect((await seasonAll(token, { id: 'x' }, at(2), at(4), 20000)).status).toBe(400);
    });

    it('name at least one listing', async () => {
      await start();
      const token = await host();
      expect((await blockAll(token, [], at(2), at(4))).status).toBe(422);
      expect((await seasonAll(token, [], at(2), at(4), 20000)).status).toBe(422);
    });

    it('name each listing once', async () => {
      await start();
      const token = await host();
      const own = await publishedId(token);
      expect((await blockAll(token, [own, own], at(2), at(4))).status).toBe(422);
      expect((await seasonAll(token, [own, own], at(2), at(4), 20000)).status).toBe(422);
    });

    it('name at most 50 listings', async () => {
      await start();
      const token = await host();
      const many = Array.from({ length: 51 }, (_, index) => `listing-${index}`);
      expect((await blockAll(token, many, at(2), at(4))).status).toBe(422);
      expect((await seasonAll(token, many, at(2), at(4), 20000)).status).toBe(422);
    });
  });

  describe('setting seasons in several listings', () => {
    it('prices the range in every listing named, and leaves the others as they were', async () => {
      await start();
      const token = await host();
      const first = await publishedId(token);
      const second = await publishedId(token);
      const left = await publishedId(token);

      const reply = await seasonAll(token, [first, second], at(2), at(4), 20000);
      expect(reply.status).toBe(200);
      expect(reply.body.map((listing: { id: string }) => listing.id)).toEqual([first, second]);
      for (const id of [first, second]) {
        expect(await priceOf(id, at(0), at(6))).toEqual({
          [at(0)]: 12000,
          [at(1)]: 12000,
          [at(2)]: 20000,
          [at(3)]: 20000,
          [at(4)]: 12000,
          [at(5)]: 12000,
        });
      }
      expect(Object.values(await priceOf(left, at(0), at(6)))).toEqual([12000, 12000, 12000, 12000, 12000, 12000]);
    });

    it('replaces an earlier season on the nights they share', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      expect((await seasonAll(token, [id], at(0), at(4), 15000)).status).toBe(200);

      expect((await seasonAll(token, [id], at(2), at(4), 20000)).status).toBe(200);
      expect(await priceOf(id, at(0), at(4))).toEqual({
        [at(0)]: 15000,
        [at(1)]: 15000,
        [at(2)]: 20000,
        [at(3)]: 20000,
      });
    });

    it("refuses the whole when a listing is not the caller's, and changes none", async () => {
      await start();
      const token = await host();
      const own = await publishedId(token);
      const foreign = await publishedId(await host());

      expect((await seasonAll(token, [own, foreign], at(2), at(4), 20000)).status).toBe(403);
      expect(Object.values(await priceOf(own, at(0), at(6)))).toEqual(Array(6).fill(12000));
    });

    it('refuses the whole when a listing does not exist, with 404, and changes none', async () => {
      await start();
      const token = await host();
      const own = await publishedId(token);

      expect((await seasonAll(token, [own, 'no-such-listing'], at(2), at(4), 20000)).status).toBe(404);
      expect(Object.values(await priceOf(own, at(0), at(6)))).toEqual(Array(6).fill(12000));
    });

    it('refuses the whole when a listing is archived, with 409, and changes none', async () => {
      await start();
      const token = await host();
      const live = await publishedId(token);
      const archived = await publishedId(token);
      expect((await request('POST', `/listings/${archived}/archive`, { token })).status).toBe(200);

      expect((await seasonAll(token, [live, archived], at(2), at(4), 20000)).status).toBe(409);
      expect(Object.values(await priceOf(live, at(0), at(6)))).toEqual(Array(6).fill(12000));
    });

    it('refuses a price below the least a season may set, with 422, and changes none', async () => {
      await start();
      const token = await host();
      const own = await publishedId(token);

      expect((await seasonAll(token, [own], at(2), at(4), 50)).status).toBe(422);
      expect(Object.values(await priceOf(own, at(0), at(6)))).toEqual(Array(6).fill(12000));
    });
  });

  describe('a booking and a bulk block on the same nights', () => {
    it('end with one of the two, never both', async () => {
      // Two servers on one file, as a deployment may run: the booking and the block are made through different ones.
      const first = await start();
      const second = await start();
      const token = await host();
      const guest = await traveller();

      for (const round of [0, 1, 2]) {
        const listing = await publishedId(token);
        const checkIn = at(10 + round * 5);
        const checkOut = at(12 + round * 5);
        const sharedNights = [at(10 + round * 5), at(11 + round * 5)];
        const quote = await quoteFor(guest, listing, checkIn, checkOut);

        const [booked, blocked] = await Promise.all([
          request('POST', '/bookings', { token: guest, body: { quoteId: quote }, via: first }),
          blockAll(token, [listing], checkIn, checkOut, second),
        ]);

        // Either way the shared nights are taken once: by the booking, or by the block that came first.
        if (booked.status === 201) {
          expect(blocked.status).toBe(409);
        } else {
          expect(booked.status).toBe(409);
          expect(blocked.status).toBe(200);
        }
        expect(await unavailableNights(listing, checkIn, checkOut)).toEqual(sharedNights);
      }
    });
  });
});
