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

/** The date `days` days from today, written `YYYY-MM-DD`: quotes are only given from today on. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('seasonal prices', () => {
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

  /** A host's listing, created with `description` and then moved to `status` through the lifecycle. */
  async function listingIn(status: 'draft' | 'published' | 'archived', signed: Signed = host): Promise<string> {
    const id = (await send('POST', '/listings', description, signed.token)).body.id;
    if (status === 'published') await send('POST', `/listings/${id}/publish`, undefined, signed.token);
    if (status === 'archived') await send('POST', `/listings/${id}/archive`, undefined, signed.token);
    return id;
  }

  const season = (id: string, from: unknown, to: unknown, nightlyPrice: unknown, signed: Signed = host) =>
    send('POST', `/listings/${id}/seasonal-prices`, { from, to, nightlyPrice }, signed.token);
  const clear = (id: string, from: unknown, to: unknown, signed: Signed = host) =>
    send('POST', `/listings/${id}/seasonal-prices/clear`, { from, to }, signed.token);
  const prices = (id: string, from: string, to: string, token?: string) =>
    send('GET', `/listings/${id}/prices?from=${from}&to=${to}`, undefined, token);
  /** The nightly price of each night of a prices answer, in order. */
  const nightlyPrices = (days: { date: string; nightlyPrice: number }[]) => days.map(day => day.nightlyPrice);
  /** The ids a search for `query` finds. */
  const found = async (query: string): Promise<string[]> =>
    (await send('GET', `/listings${query}`)).body.map((listing: { id: string }) => listing.id);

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

  describe('setting a season', () => {
    it('sets the nightly price of each night of the range, and the nights around it keep the listing’s price', async () => {
      const id = await listingIn('published');
      expect((await season(id, '2026-08-01', '2026-08-04', 20000)).status).toBe(204);

      const days = await prices(id, '2026-07-31', '2026-08-05');
      expect(days.status).toBe(200);
      expect(days.body).toEqual([
        { date: '2026-07-31', nightlyPrice: 12000 },
        { date: '2026-08-01', nightlyPrice: 20000 },
        { date: '2026-08-02', nightlyPrice: 20000 },
        { date: '2026-08-03', nightlyPrice: 20000 },
        { date: '2026-08-04', nightlyPrice: 12000 },
      ]);
    });

    it('a later season replaces an earlier one on the nights they share, and keeps the rest of the earlier one', async () => {
      const id = await listingIn('published');
      await season(id, '2026-08-01', '2026-08-10', 20000);
      expect((await season(id, '2026-08-05', '2026-08-15', 15000)).status).toBe(204);

      const days = (await prices(id, '2026-08-01', '2026-08-16')).body;
      expect(nightlyPrices(days)).toEqual([
        20000,
        20000,
        20000,
        20000, // 1 to 4: the earlier season
        15000,
        15000,
        15000,
        15000,
        15000, // 5 to 9: shared, so the later one
        15000,
        15000,
        15000,
        15000,
        15000, // 10 to 14: the later one alone
        12000, // 15: no season
      ]);
    });

    it('accepts a range of 1 to 365 nights and refuses none, or more than 365', async () => {
      const id = await listingIn('published');
      expect((await season(id, '2026-07-01', '2026-07-02', 20000)).status).toBe(204);
      expect((await season(id, '2026-01-01', '2027-01-01', 20000)).status).toBe(204);
      expect((await season(id, '2026-07-01', '2026-07-01', 20000)).status).toBe(422);
      expect((await season(id, '2026-07-02', '2026-07-01', 20000)).status).toBe(422);
      expect((await season(id, '2026-01-01', '2027-01-02', 20000)).status).toBe(422);
    });

    it('refuses a date that is not a real date written YYYY-MM-DD with 422, and a missing one with 400', async () => {
      const id = await listingIn('published');
      expect((await season(id, '2026-02-30', '2026-03-02', 20000)).status).toBe(422);
      expect((await season(id, '2026-07-01', '07/04/2026', 20000)).status).toBe(422);
      expect((await season(id, undefined, '2026-07-04', 20000)).status).toBe(400);
      expect((await season(id, '2026-07-01', 20260704, 20000)).status).toBe(400);
    });

    it('accepts a price of at least 100 cents, refuses less or a price that is not whole cents with 422, and one that is not a number with 400', async () => {
      const id = await listingIn('published');
      expect((await season(id, '2026-07-01', '2026-07-02', 99)).status).toBe(422);
      expect((await season(id, '2026-07-01', '2026-07-02', 12000.5)).status).toBe(422);
      expect((await season(id, '2026-07-01', '2026-07-02', '20000')).status).toBe(400);
      expect((await season(id, '2026-07-01', '2026-07-02', undefined)).status).toBe(400);
      expect((await season(id, '2026-07-01', '2026-07-02', 100)).status).toBe(204);
      expect(nightlyPrices((await prices(id, '2026-07-01', '2026-07-02')).body)).toEqual([100]);
    });

    it('refuses a body that is not an object with 400, and a refused season changes no night', async () => {
      const id = await listingIn('published');
      expect((await send('POST', `/listings/${id}/seasonal-prices`, ['not', 'an', 'object'], host.token)).status).toBe(
        400,
      );
      expect((await season(id, '2026-07-01', '2026-07-03', 0)).status).toBe(422);
      expect(nightlyPrices((await prices(id, '2026-07-01', '2026-07-03')).body)).toEqual([12000, 12000]);
    });
  });

  describe('clearing a season', () => {
    it('sets the nights of the range back to the nightly price, and the nights outside it keep their season', async () => {
      const id = await listingIn('published');
      await season(id, '2026-08-01', '2026-08-10', 20000);
      expect((await clear(id, '2026-08-03', '2026-08-06')).status).toBe(204);

      const days = (await prices(id, '2026-08-01', '2026-08-10')).body;
      expect(nightlyPrices(days)).toEqual([20000, 20000, 12000, 12000, 12000, 20000, 20000, 20000, 20000]);
    });

    it('clears nothing in a range with no season, and touches no other listing', async () => {
      const id = await listingIn('published');
      const other = await listingIn('published');
      await season(other, '2026-08-01', '2026-08-03', 20000);
      expect((await clear(id, '2026-08-01', '2026-08-03')).status).toBe(204);
      expect(nightlyPrices((await prices(other, '2026-08-01', '2026-08-03')).body)).toEqual([20000, 20000]);
    });

    it('refuses a range that is not a range of nights with 400 or 422', async () => {
      const id = await listingIn('published');
      expect((await clear(id, undefined, '2026-08-03')).status).toBe(400);
      expect((await clear(id, '2026-08-03', '2026-08-01')).status).toBe(422);
      expect((await send('POST', `/listings/${id}/seasonal-prices/clear`, 'nope', host.token)).status).toBe(400);
    });
  });

  describe('who may set and clear a season', () => {
    it('lets only the listing’s host set and clear a season', async () => {
      const id = await listingIn('published');
      expect((await season(id, '2026-08-01', '2026-08-03', 20000, otherHost)).status).toBe(403);
      expect((await season(id, '2026-08-01', '2026-08-03', 20000, traveller)).status).toBe(403);
      expect((await clear(id, '2026-08-01', '2026-08-03', otherHost)).status).toBe(403);
      expect((await clear(id, '2026-08-01', '2026-08-03', traveller)).status).toBe(403);
      expect(
        (
          await send('POST', `/listings/${id}/seasonal-prices`, {
            from: '2026-08-01',
            to: '2026-08-03',
            nightlyPrice: 20000,
          })
        ).status,
      ).toBe(401);
      expect(
        (
          await send(
            'POST',
            `/listings/${id}/seasonal-prices/clear`,
            { from: '2026-08-01', to: '2026-08-03' },
            'made-up-token',
          )
        ).status,
      ).toBe(401);
      expect(nightlyPrices((await prices(id, '2026-08-01', '2026-08-03')).body)).toEqual([12000, 12000]);
    });

    it('does not show a draft listing to anyone but its host: they get 404 for it', async () => {
      const id = await listingIn('draft');
      expect((await season(id, '2026-08-01', '2026-08-03', 20000, otherHost)).status).toBe(404);
      expect((await season(id, '2026-08-01', '2026-08-03', 20000)).status).toBe(204);
    });

    it('refuses to set or clear a season on an archived listing with 409', async () => {
      const id = await listingIn('archived');
      expect((await season(id, '2026-08-01', '2026-08-03', 20000)).status).toBe(409);
      expect((await clear(id, '2026-08-01', '2026-08-03')).status).toBe(409);
    });
  });

  describe('reading the prices', () => {
    it('lets anyone who can see the listing read the price of each night, signed in or not', async () => {
      const id = await listingIn('published');
      await season(id, '2026-08-01', '2026-08-02', 20000);
      expect(nightlyPrices((await prices(id, '2026-08-01', '2026-08-03')).body)).toEqual([20000, 12000]);
      expect(nightlyPrices((await prices(id, '2026-08-01', '2026-08-03', traveller.token)).body)).toEqual([
        20000, 12000,
      ]);
    });

    it('answers one entry per night, in date order, with the date written YYYY-MM-DD', async () => {
      const id = await listingIn('published');
      const days = (await prices(id, '2026-02-27', '2026-03-02')).body;
      expect(days).toEqual([
        { date: '2026-02-27', nightlyPrice: 12000 },
        { date: '2026-02-28', nightlyPrice: 12000 },
        { date: '2026-03-01', nightlyPrice: 12000 },
      ]);
    });

    it('shows a draft listing only to its host', async () => {
      const id = await listingIn('draft');
      expect((await prices(id, '2026-08-01', '2026-08-03')).status).toBe(404);
      expect((await prices(id, '2026-08-01', '2026-08-03', otherHost.token)).status).toBe(404);
      expect((await prices(id, '2026-08-01', '2026-08-03', host.token)).status).toBe(200);
    });

    it('refuses a range that is not a range of 1 to 365 nights, and a made-up token, and a listing that does not exist', async () => {
      const id = await listingIn('published');
      expect((await send('GET', `/listings/${id}/prices?from=2026-08-01`)).status).toBe(400);
      expect((await prices(id, '2026-08-03', '2026-08-01')).status).toBe(422);
      expect((await prices(id, '2026-01-01', '2027-01-02')).status).toBe(422);
      expect(
        (await send('GET', `/listings/${id}/prices?from=2026-08-01&to=2026-08-03`, undefined, 'made-up-token')).status,
      ).toBe(401);
      expect((await prices('00000000-0000-0000-0000-000000000000', '2026-08-01', '2026-08-03')).status).toBe(404);
    });
  });

  describe('quotes, bookings and search', () => {
    it("a quote's nights line is the sum of each night's own price", async () => {
      const id = await listingIn('published');
      await season(id, dayFromToday(10), dayFromToday(12), 20000);
      const quote = await send(
        'POST',
        '/quotes',
        { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(13), guests: 1 },
        traveller.token,
      );
      expect(quote.status).toBe(201);

      const stored = (await send('GET', `/quotes/${quote.body.id}`, undefined, traveller.token)).body;
      expect(stored.lines[0]).toEqual({ label: 'Nights', for: 'host', amount: 20000 + 20000 + 12000 });
      expect(stored.total).toBe(52000 + 2500);
    });

    it('a quote and a booking given before a season keep the prices they were given at', async () => {
      const id = await listingIn('published');
      const quote = await send(
        'POST',
        '/quotes',
        { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(13), guests: 1 },
        traveller.token,
      );
      await season(id, dayFromToday(10), dayFromToday(13), 20000);

      const stored = (await send('GET', `/quotes/${quote.body.id}`, undefined, traveller.token)).body;
      expect(stored.lines[0].amount).toBe(36000);

      const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
      expect(booked.status).toBe(201);
      const read = (await send('GET', `/bookings/${booked.body.id}`, undefined, traveller.token)).body;
      expect(read.lines[0].amount).toBe(36000);
      expect(read.total).toBe(36000 + 2500);
    });

    it('the highest-price filter still compares the nightly price, not the seasons', async () => {
      const id = await listingIn('published');
      await season(id, '2026-08-01', '2026-08-03', 50000);
      expect(await found('?city=Lisbon&guests=1&maxPrice=12000')).toEqual([id]);
      expect(await found('?city=Lisbon&guests=1&maxPrice=11999')).toEqual([]);
    });
  });
});
