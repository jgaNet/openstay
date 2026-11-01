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

/** The nights the tests price are a few days ahead, so a quote for them is never for a past night. */
const at = (night: number) => day(30 + night);

describe('seasonal prices', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-seasons-'));
    databasePath = join(folder, 'openstay.db');
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  async function start(): Promise<Application> {
    app = await createApplication({ databasePath });
    await app.start(0);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token, authorization }: { body?: unknown; token?: string; authorization?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    if (authorization !== undefined) {
      headers.authorization = authorization;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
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

  const setSeason = (id: string, token: string | undefined, from: string, to: string, nightlyPrice: number) =>
    request('POST', `/listings/${id}/seasonal-prices`, { token, body: { from, to, nightlyPrice } });
  const clearSeasons = (id: string, token: string | undefined, from: string, to: string) =>
    request('POST', `/listings/${id}/seasonal-prices/clear`, { token, body: { from, to } });
  const prices = (id: string, from: string, to: string, token?: string) =>
    request('GET', `/listings/${id}/prices?from=${from}&to=${to}`, { token });

  /** The price of each night, as the price list gives it, for the nights `from` up to `to`. */
  const priceList = (nights: [string, number][]) => nights.map(([date, nightlyPrice]) => ({ date, nightlyPrice }));

  const askQuote = (token: string, listingId: string, checkIn: string, checkOut: string, guests = 2) =>
    request('POST', '/quotes', { token, body: { listingId, checkIn, checkOut, guests } });

  /** The nights line and total of a quote, read back by the traveller who asked for it. */
  async function quoted(token: string, listingId: string, checkIn: string, checkOut: string) {
    const asked = await askQuote(token, listingId, checkIn, checkOut);
    expect(asked.status).toBe(201);
    const read = await request('GET', `/quotes/${asked.body.id}`, { token });
    expect(read.status).toBe(200);
    return read.body as { id: string; total: number; lines: { label: string; amount: number }[] };
  }

  const nightsAmount = (quote: { lines: { label: string; amount: number }[] }) =>
    quote.lines.find(line => line.label === 'Nights')!.amount;

  describe('setting a season', () => {
    it('prices each night of its range, and answers the listing', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      const reply = await setSeason(id, token, at(0), at(3), 20000);
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({ id, nightlyPrice: 12000, status: 'published' });

      const reading = await prices(id, at(0), at(5), token);
      expect(reading.status).toBe(200);
      expect(reading.body).toEqual(
        priceList([
          [at(0), 20000],
          [at(1), 20000],
          [at(2), 20000],
          [at(3), 12000],
          [at(4), 12000],
        ]),
      );
    });

    it('lets a later season replace an earlier one on the nights they share', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setSeason(id, token, at(0), at(4), 15000);
      expect((await setSeason(id, token, at(2), at(6), 20000)).status).toBe(200);

      const reading = await prices(id, at(0), at(6), token);
      expect(reading.body).toEqual(
        priceList([
          [at(0), 15000],
          [at(1), 15000],
          [at(2), 20000],
          [at(3), 20000],
          [at(4), 20000],
          [at(5), 20000],
        ]),
      );
    });

    it('may be set on a draft, which only its host can read', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      expect((await setSeason(id, token, at(0), at(2), 30000)).status).toBe(200);
      expect((await prices(id, at(0), at(2), token)).body).toEqual(
        priceList([
          [at(0), 30000],
          [at(1), 30000],
        ]),
      );
    });

    it('takes a range of one night, and of 365 nights, but not 366', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      expect((await setSeason(id, token, at(0), at(1), 13000)).status).toBe(200);
      expect((await setSeason(id, token, at(0), day(30 + 365), 13000)).status).toBe(200);
      expect((await setSeason(id, token, at(0), day(30 + 366), 13000)).status).toBe(422);
    });

    it('takes a price of at least 100 cents, and refuses one that is not a whole number of cents', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      expect((await setSeason(id, token, at(0), at(2), 100)).status).toBe(200);
      expect((await setSeason(id, token, at(0), at(2), 99)).status).toBe(422);
      expect((await setSeason(id, token, at(0), at(2), 12000.5)).status).toBe(422);
      expect((await setSeason(id, token, at(0), at(2), -100)).status).toBe(422);
    });

    it('refuses a body with a field missing or mistyped with 400, and a range or price not allowed with 422', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      const post = (body: unknown) => request('POST', `/listings/${id}/seasonal-prices`, { token, body });

      expect((await post({ from: at(0), to: at(2) })).status).toBe(400);
      expect((await post({ from: at(0), to: at(2), nightlyPrice: '12000' })).status).toBe(400);
      expect((await post({ to: at(2), nightlyPrice: 12000 })).status).toBe(400);
      expect((await post({ from: at(2), to: at(2), nightlyPrice: 12000 })).status).toBe(422);
      expect((await post({ from: at(2), to: at(0), nightlyPrice: 12000 })).status).toBe(422);
      expect((await post({ from: 'tomorrow', to: at(2), nightlyPrice: 12000 })).status).toBe(422);
      expect((await post(['not', 'an', 'object'])).status).toBe(400);
    });

    it('is refused to anyone but the listing’s host, with 403, and to someone who cannot see it, with 404', async () => {
      await start();
      const token = await host();
      const otherHost = await host();
      const id = await publishedId(token);
      const draft = await createdId(token);

      expect((await setSeason(id, undefined, at(0), at(2), 20000)).status).toBe(401);
      expect((await setSeason(id, await traveller(), at(0), at(2), 20000)).status).toBe(403);
      expect((await setSeason(id, otherHost, at(0), at(2), 20000)).status).toBe(403);
      expect((await setSeason(draft, await traveller(), at(0), at(2), 20000)).status).toBe(404);
      expect((await setSeason(draft, otherHost, at(0), at(2), 20000)).status).toBe(404);
    });

    it('is refused on an archived listing with 409, and sets nothing', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      expect((await request('POST', `/listings/${id}/archive`, { token })).status).toBe(200);
      expect((await setSeason(id, token, at(0), at(2), 20000)).status).toBe(409);
      expect((await prices(id, at(0), at(2), token)).body).toEqual(
        priceList([
          [at(0), 12000],
          [at(1), 12000],
        ]),
      );
    });
  });

  describe('clearing a season', () => {
    it('sends the cleared nights back to the listing’s nightly price', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setSeason(id, token, at(0), at(5), 20000);

      const reply = await clearSeasons(id, token, at(1), at(3));
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({ id, nightlyPrice: 12000 });

      const reading = await prices(id, at(0), at(5), token);
      expect(reading.body).toEqual(
        priceList([
          [at(0), 20000],
          [at(1), 12000],
          [at(2), 12000],
          [at(3), 20000],
          [at(4), 20000],
        ]),
      );
    });

    it('clears nights with no season and changes nothing', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      expect((await clearSeasons(id, token, at(0), at(3))).status).toBe(200);
      expect((await prices(id, at(0), at(3), token)).body).toEqual(
        priceList([
          [at(0), 12000],
          [at(1), 12000],
          [at(2), 12000],
        ]),
      );
    });

    it('refuses a range that is not one, with 422, and a missing field with 400', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      expect((await clearSeasons(id, token, at(2), at(2))).status).toBe(422);
      expect((await clearSeasons(id, token, 'not-a-date', at(2))).status).toBe(422);
      expect(
        (await request('POST', `/listings/${id}/seasonal-prices/clear`, { token, body: { to: at(2) } })).status,
      ).toBe(400);
    });

    it('is refused to anyone but the host, and on an archived listing', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setSeason(id, token, at(0), at(3), 20000);
      expect((await clearSeasons(id, await traveller(), at(0), at(3))).status).toBe(403);
      expect((await clearSeasons(id, undefined, at(0), at(3))).status).toBe(401);

      await request('POST', `/listings/${id}/archive`, { token });
      expect((await clearSeasons(id, token, at(0), at(3))).status).toBe(409);
    });
  });

  describe('reading prices', () => {
    it('gives one price per night, in date order, to anyone, signed in or not', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setSeason(id, token, at(1), at(2), 20000);

      const reading = await prices(id, at(0), at(3));
      expect(reading.status).toBe(200);
      expect(reading.body).toEqual(
        priceList([
          [at(0), 12000],
          [at(1), 20000],
          [at(2), 12000],
        ]),
      );
    });

    it('is read by the host of a draft, and not by anyone else: they see it as not there, with 404', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);
      expect((await prices(id, at(0), at(2), token)).status).toBe(200);
      expect((await prices(id, at(0), at(2), await traveller())).status).toBe(404);
      expect((await prices('no-such-listing', at(0), at(2))).status).toBe(404);
    });

    it('refuses a range it cannot read with 400', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      expect((await request('GET', `/listings/${id}/prices?to=${at(2)}`)).status).toBe(400);
      expect((await request('GET', `/listings/${id}/prices?from=${at(2)}&to=${at(2)}`)).status).toBe(400);
      expect((await request('GET', `/listings/${id}/prices?from=${at(0)}&to=${day(30 + 366)}`)).status).toBe(400);
    });
  });

  describe('quotes and bookings', () => {
    it('price the nights line as the sum of each night’s own price', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setSeason(id, token, at(1), at(3), 20000);

      // Nights at(0) to at(3): 12000 + 20000 + 20000 + 12000 = 64000; the cleaning fee is 2500 on top.
      const quote = await quoted(await traveller(), id, at(0), at(4));
      expect(nightsAmount(quote)).toBe(64000);
      expect(quote.total).toBe(66500);
    });

    it('keep the price they were given: a season set later does not change a quote or a booking', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      const travelling = await traveller();

      const before = await quoted(travelling, id, at(0), at(2));
      expect(nightsAmount(before)).toBe(24000);
      const booked = await request('POST', '/bookings', { token: travelling, body: { quoteId: before.id } });
      expect(booked.status).toBe(201);

      await setSeason(id, token, at(0), at(5), 50000);
      expect(nightsAmount((await request('GET', `/quotes/${before.id}`, { token: travelling })).body)).toBe(24000);
      expect((await request('GET', `/bookings/${booked.body.id}`, { token: travelling })).body.total).toBe(26500);

      // The nights at(0) and at(1) are held by the booking, so a new quote takes nights the booking does not hold.
      expect(nightsAmount(await quoted(travelling, id, at(3), at(5)))).toBe(100000);
    });

    it('go back to the nightly price once a season is cleared', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setSeason(id, token, at(0), at(2), 20000);
      await clearSeasons(id, token, at(0), at(2));
      expect(nightsAmount(await quoted(await traveller(), id, at(0), at(2)))).toBe(24000);
    });

    it('do not change a search: it still compares the listing’s nightly price, not its seasons', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setSeason(id, token, at(0), at(2), 30000);

      const cheaper = await request('GET', '/listings?city=Lisbon&maxPrice=12000');
      expect(cheaper.body.map((listing: { id: string }) => listing.id)).toEqual([id]);
      const dearer = await request('GET', '/listings?city=Lisbon&maxPrice=11999');
      expect(dearer.body).toEqual([]);
    });
  });
});
