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

/** The date `days` days from today, written `YYYY-MM-DD`: quotes and prices are only given from today on. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('prices for many nights at once', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;
  let manager: Signed;
  let viewer: Signed;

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

  const setPrices = (id: string, prices: unknown, token = host.token) =>
    send('PUT', `/listings/${id}/prices`, { prices }, token);
  const priceOf = (date: string) => ({ date, nightlyPrice: 15000 });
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
    manager = await signIn('manager@example.com', ['traveller']);
    viewer = await signIn('viewer@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  describe('setting the prices', () => {
    it('sets each night given, and the nights not given keep the listing’s price', async () => {
      const id = await listingIn('published');
      const from = dayFromToday(30);
      const to = dayFromToday(33);

      const reply = await setPrices(id, [priceOf(from), priceOf(dayFromToday(31))]);
      expect(reply.status).toBe(204);
      expect(await nightlyPricesOf(id, from, to)).toEqual([15000, 15000, 12000]);
    });

    it('replaces the season of a night that has one, and keeps the seasons of the nights not given', async () => {
      const id = await listingIn('published');
      const season = await send(
        'POST',
        `/listings/${id}/seasonal-prices`,
        { from: dayFromToday(40), to: dayFromToday(44), nightlyPrice: 20000 },
        host.token,
      );
      expect(season.status).toBe(204);

      expect((await setPrices(id, [priceOf(dayFromToday(41)), priceOf(dayFromToday(42))])).status).toBe(204);
      expect(await nightlyPricesOf(id, dayFromToday(40), dayFromToday(44))).toEqual([20000, 15000, 15000, 20000]);
    });

    it('sets the prices of a year at once, a leap year included, and refuses 367 nights', async () => {
      const id = await listingIn('published');
      const start = Date.parse(`${dayFromToday(0)}T00:00:00Z`);
      const year = Array.from({ length: 366 }, (_, index) => ({
        date: new Date(start + index * DAY_MS).toISOString().slice(0, 10),
        nightlyPrice: 15000,
      }));
      expect((await setPrices(id, year)).status).toBe(204);
      expect(await nightlyPricesOf(id, year[0].date, year[365].date)).toHaveLength(365);

      const tooMany = [...year, { date: dayFromToday(367), nightlyPrice: 15000 }];
      expect((await setPrices(id, tooMany)).status).toBe(422);
    });

    it('answers no body, and sets one night when given one', async () => {
      const id = await listingIn('published');
      const reply = await setPrices(id, [priceOf(dayFromToday(50))]);
      expect(reply.status).toBe(204);
      expect(reply.body).toBeUndefined();
    });
  });

  describe('all or nothing', () => {
    it('refuses every night when a date is given twice, and changes none', async () => {
      const id = await listingIn('published');
      const from = dayFromToday(60);
      const reply = await setPrices(id, [priceOf(from), { date: from, nightlyPrice: 16000 }]);
      expect(reply.status).toBe(422);
      expect(await nightlyPricesOf(id, from, dayFromToday(61))).toEqual([12000]);
    });

    it('refuses every night when one date is in the past, and changes none', async () => {
      const id = await listingIn('published');
      const reply = await setPrices(id, [priceOf(dayFromToday(70)), priceOf(dayFromToday(-1))]);
      expect(reply.status).toBe(422);
      expect(await nightlyPricesOf(id, dayFromToday(70), dayFromToday(71))).toEqual([12000]);
    });

    it('accepts today, and refuses yesterday', async () => {
      const id = await listingIn('published');
      expect((await setPrices(id, [priceOf(dayFromToday(0))])).status).toBe(204);
      expect((await setPrices(id, [priceOf(dayFromToday(-1))])).status).toBe(422);
    });

    it('refuses every night when one price is below 100 cents, and accepts exactly 100', async () => {
      const id = await listingIn('published');
      const from = dayFromToday(80);
      const refused = await setPrices(id, [priceOf(from), { date: dayFromToday(81), nightlyPrice: 99 }]);
      expect(refused.status).toBe(422);
      expect(await nightlyPricesOf(id, from, dayFromToday(82))).toEqual([12000, 12000]);

      expect((await setPrices(id, [{ date: from, nightlyPrice: 100 }])).status).toBe(204);
      expect(await nightlyPricesOf(id, from, dayFromToday(81))).toEqual([100]);
    });

    it('refuses a price that is not a whole number of cents with 422, and one that is not a number with 400', async () => {
      const id = await listingIn('published');
      expect((await setPrices(id, [{ date: dayFromToday(90), nightlyPrice: 15000.5 }])).status).toBe(422);
      expect((await setPrices(id, [{ date: dayFromToday(90), nightlyPrice: '15000' }])).status).toBe(400);
      expect((await setPrices(id, [{ date: dayFromToday(90) }])).status).toBe(400);
    });

    it('refuses a date that is not real or not written YYYY-MM-DD with 422, and one that is missing with 400', async () => {
      const id = await listingIn('published');
      expect((await setPrices(id, [{ date: '2026-02-30', nightlyPrice: 15000 }])).status).toBe(422);
      expect((await setPrices(id, [{ date: '04/07/2026', nightlyPrice: 15000 }])).status).toBe(422);
      expect((await setPrices(id, [{ nightlyPrice: 15000 }])).status).toBe(400);
      expect((await setPrices(id, [{ date: 20260704, nightlyPrice: 15000 }])).status).toBe(400);
    });

    it('refuses an empty list with 422', async () => {
      const id = await listingIn('published');
      expect((await setPrices(id, [])).status).toBe(422);
    });

    it('refuses a list that is not a list of objects with 400, and a body that is not an object with 400', async () => {
      const id = await listingIn('published');
      expect((await setPrices(id, 'nope')).status).toBe(400);
      expect((await setPrices(id, [priceOf(dayFromToday(95)), 'nope'])).status).toBe(400);
      expect((await send('PUT', `/listings/${id}/prices`, ['not', 'an', 'object'], host.token)).status).toBe(400);
    });
  });

  describe('who may set the prices', () => {
    it('lets the listing’s host set them, and a manager of its organisation too', async () => {
      const id = await listingIn('published');
      const organisation = (await send('POST', '/organisations', { name: 'Lisbon Stays' }, host.token)).body.id;
      await send(
        'POST',
        `/organisations/${organisation}/members`,
        { email: 'manager@example.com', role: 'manager' },
        host.token,
      );
      await send('POST', `/listings/${id}/move-to-organisation`, { organisationId: organisation }, host.token);

      expect((await setPrices(id, [priceOf(dayFromToday(100))], manager.token)).status).toBe(204);
      expect((await setPrices(id, [priceOf(dayFromToday(101))], host.token)).status).toBe(204);
    });

    it('refuses an organisation viewer, another host, and a traveller with 403', async () => {
      const id = await listingIn('published');
      const organisation = (await send('POST', '/organisations', { name: 'Lisbon Stays' }, host.token)).body.id;
      await send(
        'POST',
        `/organisations/${organisation}/members`,
        { email: 'viewer@example.com', role: 'viewer' },
        host.token,
      );
      await send('POST', `/listings/${id}/move-to-organisation`, { organisationId: organisation }, host.token);

      expect((await setPrices(id, [priceOf(dayFromToday(110))], viewer.token)).status).toBe(403);
      expect((await setPrices(id, [priceOf(dayFromToday(110))], otherHost.token)).status).toBe(403);
      expect((await setPrices(id, [priceOf(dayFromToday(110))], traveller.token)).status).toBe(403);
      expect(await nightlyPricesOf(id, dayFromToday(110), dayFromToday(111))).toEqual([12000]);
    });

    it('refuses a request with no account or a made-up token with 401', async () => {
      const id = await listingIn('published');
      expect((await send('PUT', `/listings/${id}/prices`, { prices: [priceOf(dayFromToday(120))] })).status).toBe(401);
      expect((await setPrices(id, [priceOf(dayFromToday(120))], 'made-up-token')).status).toBe(401);
    });

    it('does not show a draft listing to anyone but its host: they get 404 for it', async () => {
      const id = await listingIn('draft');
      expect((await setPrices(id, [priceOf(dayFromToday(130))], otherHost.token)).status).toBe(404);
      expect((await setPrices(id, [priceOf(dayFromToday(130))])).status).toBe(204);
    });

    it('refuses to set the prices of an archived listing with 409', async () => {
      const id = await listingIn('archived');
      expect((await setPrices(id, [priceOf(dayFromToday(140))])).status).toBe(409);
    });
  });

  describe('quotes and bookings already given', () => {
    it('keep the prices they were given at, and the new prices apply to quotes given after', async () => {
      const id = await listingIn('published');
      const checkIn = dayFromToday(10);
      const checkOut = dayFromToday(13);
      const quote = await send('POST', '/quotes', { listingId: id, checkIn, checkOut, guests: 1 }, traveller.token);
      expect(
        (await setPrices(id, [priceOf(checkIn), priceOf(dayFromToday(11)), priceOf(dayFromToday(12))])).status,
      ).toBe(204);

      const stored = (await send('GET', `/quotes/${quote.body.id}`, undefined, traveller.token)).body;
      expect(stored.lines[0].amount).toBe(36000);

      const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
      expect(booked.status).toBe(201);
      const read = (await send('GET', `/bookings/${booked.body.id}`, undefined, traveller.token)).body;
      expect(read.lines[0].amount).toBe(36000);

      // A quote given after the prices are set, for other nights, takes the new prices.
      expect((await setPrices(id, [priceOf(dayFromToday(20)), priceOf(dayFromToday(21))])).status).toBe(204);
      const later = await send(
        'POST',
        '/quotes',
        { listingId: id, checkIn: dayFromToday(20), checkOut: dayFromToday(22), guests: 1 },
        traveller.token,
      );
      expect(later.status).toBe(201);
      expect((await send('GET', `/quotes/${later.body.id}`, undefined, traveller.token)).body.lines[0].amount).toBe(
        30000,
      );
    });
  });
});
