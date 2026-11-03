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
const DAY_MS = 24 * 60 * 60 * 1000;
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

/** The date `days` days from today, written `YYYY-MM-DD`: quotes and holds are only given from today on. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('changing several calendars at once', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;

  async function send(method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app.address}/${app.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  /** A listing of `signed`'s, created with `description` and then moved to `status` through the lifecycle. */
  async function listingIn(status: 'draft' | 'published' | 'archived', signed: Signed = host): Promise<string> {
    const id = (await send('POST', '/listings', description, signed.token)).body.id;
    if (status === 'published') await send('POST', `/listings/${id}/publish`, undefined, signed.token);
    if (status === 'archived') await send('POST', `/listings/${id}/archive`, undefined, signed.token);
    return id;
  }

  const blockAll = (listingIds: unknown, from: unknown, to: unknown, token = host.token) =>
    send('POST', '/hosts/me/block', { listingIds, from, to }, token);
  const seasonAll = (listingIds: unknown, from: unknown, to: unknown, nightlyPrice: unknown, token = host.token) =>
    send('POST', '/hosts/me/seasonal-prices', { listingIds, from, to, nightlyPrice }, token);
  /** Whether each night of the range is available, in date order. */
  const availability = async (id: string, from: string, to: string): Promise<boolean[]> =>
    (await send('GET', `/listings/${id}/calendar?from=${from}&to=${to}`)).body.map(
      (day: { available: boolean }) => day.available,
    );
  /** The nightly price of each night of the range, in date order. */
  const nightlyPricesOf = async (id: string, from: string, to: string): Promise<number[]> =>
    (await send('GET', `/listings/${id}/prices?from=${from}&to=${to}`)).body.map(
      (day: { nightlyPrice: number }) => day.nightlyPrice,
    );

  beforeEach(async () => {
    app = await createApplication({ databaseUrl: await testDatabaseUrl() });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  describe('bulk blocking', () => {
    it('blocks the range in every listing named, so nobody can book those nights in any of them', async () => {
      const [first, second, untouched] = [
        await listingIn('published'),
        await listingIn('published'),
        await listingIn('published'),
      ];
      const from = dayFromToday(20);
      const to = dayFromToday(23);

      expect((await blockAll([first, second], from, to)).status).toBe(204);

      expect(await availability(first, from, to)).toEqual([false, false, false]);
      expect(await availability(second, from, to)).toEqual([false, false, false]);
      expect(await availability(untouched, from, to)).toEqual([true, true, true]);

      const quote = await send(
        'POST',
        '/quotes',
        { listingId: second, checkIn: from, checkOut: to, guests: 1 },
        traveller.token,
      );
      expect(quote.status).not.toBe(201);
    });

    it('keeps a night blocked when it is blocked again, and frees nothing in the other listings', async () => {
      const first = await listingIn('published');
      const second = await listingIn('published');
      await blockAll([first], dayFromToday(30), dayFromToday(31));

      expect((await blockAll([first, second], dayFromToday(30), dayFromToday(32))).status).toBe(204);
      expect(await availability(first, dayFromToday(30), dayFromToday(32))).toEqual([false, false]);
      expect(await availability(second, dayFromToday(30), dayFromToday(32))).toEqual([false, false]);
    });
  });

  describe('bulk seasons', () => {
    it('sets the seasonal price in every listing named, and the others keep their nightly price', async () => {
      const first = await listingIn('published');
      const second = await listingIn('published');
      const untouched = await listingIn('published');
      const from = dayFromToday(40);
      const to = dayFromToday(42);

      expect((await seasonAll([first, second], from, to, 20000)).status).toBe(204);

      expect(await nightlyPricesOf(first, from, to)).toEqual([20000, 20000]);
      expect(await nightlyPricesOf(second, from, to)).toEqual([20000, 20000]);
      expect(await nightlyPricesOf(untouched, from, to)).toEqual([12000, 12000]);
    });

    it('a later bulk season replaces an earlier one on the nights they share, as one season does', async () => {
      const first = await listingIn('published');
      const second = await listingIn('published');
      await seasonAll([first, second], dayFromToday(50), dayFromToday(54), 20000);

      expect((await seasonAll([first, second], dayFromToday(52), dayFromToday(56), 15000)).status).toBe(204);
      expect(await nightlyPricesOf(first, dayFromToday(50), dayFromToday(56))).toEqual([
        20000, 20000, 15000, 15000, 15000, 15000,
      ]);
      expect(await nightlyPricesOf(second, dayFromToday(50), dayFromToday(56))).toEqual([
        20000, 20000, 15000, 15000, 15000, 15000,
      ]);
    });
  });

  describe('all or nothing', () => {
    it('blocks nothing when one listing is another host’s published listing, and says it is not theirs', async () => {
      const mine = await listingIn('published');
      const theirs = await listingIn('published', otherHost);
      const from = dayFromToday(60);
      const to = dayFromToday(62);

      expect((await blockAll([mine, theirs], from, to)).status).toBe(403);
      expect(await availability(mine, from, to)).toEqual([true, true]);
    });

    it('blocks nothing when one listing is another host’s draft, which does not exist for them', async () => {
      const mine = await listingIn('published');
      const theirsDraft = await listingIn('draft', otherHost);

      expect((await blockAll([mine, theirsDraft], dayFromToday(60), dayFromToday(61))).status).toBe(404);
      expect(await availability(mine, dayFromToday(60), dayFromToday(61))).toEqual([true]);
    });

    it('blocks nothing when one listing does not exist', async () => {
      const mine = await listingIn('published');

      expect((await blockAll([mine, 'no-such-listing'], dayFromToday(60), dayFromToday(61))).status).toBe(404);
      expect(await availability(mine, dayFromToday(60), dayFromToday(61))).toEqual([true]);
    });

    it('blocks nothing when one listing is archived, which cannot change', async () => {
      const mine = await listingIn('published');
      const archived = await listingIn('archived');

      expect((await blockAll([mine, archived], dayFromToday(60), dayFromToday(61))).status).toBe(409);
      expect(await availability(mine, dayFromToday(60), dayFromToday(61))).toEqual([true]);
    });

    it('blocks nothing when a night is booked in one listing, and says a booked night cannot be blocked', async () => {
      const booked = await listingIn('published');
      const free = await listingIn('published');
      const checkIn = dayFromToday(70);
      const checkOut = dayFromToday(72);
      const quote = await send('POST', '/quotes', { listingId: booked, checkIn, checkOut, guests: 1 }, traveller.token);
      expect((await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token)).status).toBe(201);

      const refused = await blockAll([free, booked], checkIn, checkOut);
      expect(refused.status).toBe(409);
      expect(refused.body.error).toBe('a booked night cannot be blocked');
      expect(await availability(free, checkIn, checkOut)).toEqual([true, true]);
    });

    it('blocks nothing when a night is requested in one listing, which waits for its host and keeps its nights', async () => {
      const requested = await listingIn('draft');
      await send('PUT', `/listings/${requested}/booking-mode`, { mode: 'request' }, host.token);
      await send('POST', `/listings/${requested}/publish`, undefined, host.token);
      const free = await listingIn('published');
      const checkIn = dayFromToday(75);
      const checkOut = dayFromToday(77);
      const quote = await send(
        'POST',
        '/quotes',
        { listingId: requested, checkIn, checkOut, guests: 1 },
        traveller.token,
      );
      expect((await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token)).status).toBe(201);

      const refused = await blockAll([free, requested], checkIn, checkOut);
      expect(refused.status).toBe(409);
      expect(refused.body.error).toBe('a booked night cannot be blocked');
      expect(await availability(free, checkIn, checkOut)).toEqual([true, true]);
    });

    it('blocks nothing when a night is held by a traveller in one listing', async () => {
      const held = await listingIn('published');
      const free = await listingIn('published');
      const checkIn = dayFromToday(80);
      const checkOut = dayFromToday(82);
      expect(
        (await send('POST', '/holds', { listingId: held, checkIn, checkOut, guests: 1 }, traveller.token)).status,
      ).toBe(201);

      const refused = await blockAll([free, held], checkIn, checkOut);
      expect(refused.status).toBe(409);
      expect(refused.body.error).toBe('a held night cannot be blocked');
      expect(await availability(free, checkIn, checkOut)).toEqual([true, true]);
    });

    it('sets no season in any listing when one of them is another host’s', async () => {
      const mine = await listingIn('published');
      const theirs = await listingIn('published', otherHost);

      expect((await seasonAll([mine, theirs], dayFromToday(90), dayFromToday(92), 20000)).status).toBe(403);
      expect(await nightlyPricesOf(mine, dayFromToday(90), dayFromToday(92))).toEqual([12000, 12000]);
    });

    it('sets no season in any listing when one is archived, or does not exist', async () => {
      const mine = await listingIn('published');
      const archived = await listingIn('archived');

      expect((await seasonAll([mine, archived], dayFromToday(90), dayFromToday(92), 20000)).status).toBe(409);
      expect((await seasonAll([mine, 'no-such-listing'], dayFromToday(90), dayFromToday(92), 20000)).status).toBe(404);
      expect(await nightlyPricesOf(mine, dayFromToday(90), dayFromToday(92))).toEqual([12000, 12000]);
    });
  });

  describe('the request', () => {
    it('lets only a signed-in host change calendars: a token is needed, and a traveller is refused', async () => {
      const id = await listingIn('published');
      expect((await blockAll([id], dayFromToday(10), dayFromToday(11), '')).status).toBe(401);
      expect(
        (await send('POST', '/hosts/me/block', { listingIds: [id], from: dayFromToday(10), to: dayFromToday(11) }))
          .status,
      ).toBe(401);
      expect((await blockAll([id], dayFromToday(10), dayFromToday(11), traveller.token)).status).toBe(403);
      expect(
        (
          await send(
            'POST',
            '/hosts/me/seasonal-prices',
            { listingIds: [id], from: dayFromToday(10), to: dayFromToday(11), nightlyPrice: 20000 },
            traveller.token,
          )
        ).status,
      ).toBe(403);
      expect(await availability(id, dayFromToday(10), dayFromToday(11))).toEqual([true]);
    });

    it('refuses a listingIds that is not a list of ids with 400, and one that names no listing, too many, or one twice with 422', async () => {
      const id = await listingIn('published');
      const from = dayFromToday(10);
      const to = dayFromToday(11);
      expect((await blockAll(undefined, from, to)).status).toBe(400);
      expect((await blockAll(id, from, to)).status).toBe(400);
      expect((await blockAll([id, 7], from, to)).status).toBe(400);
      expect((await blockAll([], from, to)).status).toBe(422);
      expect((await blockAll([id, id], from, to)).status).toBe(422);
      const tooMany = Array.from({ length: 51 }, (_, index) => `listing-${index}`);
      expect((await blockAll(tooMany, from, to)).status).toBe(422);
      expect((await seasonAll([], from, to, 20000)).status).toBe(422);
      expect((await seasonAll([id, id], from, to, 20000)).status).toBe(422);
    });

    it('refuses a body that is not an object with 400, and a range or a price that is not valid with 422', async () => {
      const id = await listingIn('published');
      expect((await send('POST', '/hosts/me/block', ['not', 'an', 'object'], host.token)).status).toBe(400);
      expect((await send('POST', '/hosts/me/seasonal-prices', 'a season', host.token)).status).toBe(400);
      expect((await blockAll([id], dayFromToday(10), dayFromToday(10))).status).toBe(422);
      expect((await blockAll([id], '2026-02-30', dayFromToday(10))).status).toBe(422);
      expect((await seasonAll([id], dayFromToday(10), dayFromToday(11), 20000.5)).status).toBe(422);
      expect((await seasonAll([id], dayFromToday(10), dayFromToday(11), '20000')).status).toBe(400);
      expect(await availability(id, dayFromToday(10), dayFromToday(11))).toEqual([true]);
      expect(await nightlyPricesOf(id, dayFromToday(10), dayFromToday(11))).toEqual([12000]);
    });
  });

  describe('under concurrency', () => {
    it('a booking and a bulk block of the same nights at the same moment end with one of them, never both', async () => {
      for (let round = 0; round < 5; round++) {
        const first = await listingIn('published');
        const second = await listingIn('published');
        const checkIn = dayFromToday(100 + round * 10);
        const checkOut = dayFromToday(102 + round * 10);
        const quote = await send(
          'POST',
          '/quotes',
          { listingId: first, checkIn, checkOut, guests: 1 },
          traveller.token,
        );
        expect(quote.status).toBe(201);

        const [booking, block] = await Promise.all([
          send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token),
          blockAll([first, second], checkIn, checkOut),
        ]);

        const booked = booking.status === 201;
        const blocked = block.status === 204;
        expect(booked !== blocked).toBe(true);
        if (booked) {
          expect(block.status).toBe(409);
          expect(await availability(second, checkIn, checkOut)).toEqual([true, true]);
        } else {
          expect(booking.status).not.toBe(201);
          expect(await availability(first, checkIn, checkOut)).toEqual([false, false]);
          expect(await availability(second, checkIn, checkOut)).toEqual([false, false]);
        }
      }
    });
  });
});
