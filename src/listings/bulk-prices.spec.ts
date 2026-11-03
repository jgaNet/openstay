import { Application, createApplication } from '../app';
import { newTestDatabase, TestDatabase } from '../test-database';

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

describe('setting prices for many nights at once', () => {
  let testDatabase: TestDatabase;
  let app: Application | undefined;

  beforeEach(async () => {
    testDatabase = await newTestDatabase();
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    await testDatabase.drop();
  });

  async function start(): Promise<Application> {
    app = await createApplication({ databaseUrl: testDatabase.url });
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

  const setPrices = (id: string, token: string | undefined, prices: unknown) =>
    request('PUT', `/listings/${id}/prices`, { token, body: { prices } });
  const setSeason = (id: string, token: string, from: string, to: string, nightlyPrice: number) =>
    request('POST', `/listings/${id}/seasonal-prices`, { token, body: { from, to, nightlyPrice } });
  const night = (date: string, nightlyPrice: number) => ({ date, nightlyPrice });

  /** The price of each night for the nights `from` up to `to`, as a map from night to cents. */
  async function priceOf(id: string, from: string, to: string): Promise<Record<string, number>> {
    const reply = await request('GET', `/listings/${id}/prices?from=${from}&to=${to}`);
    expect(reply.status).toBe(200);
    return Object.fromEntries(
      (reply.body as { date: string; nightlyPrice: number }[]).map(n => [n.date, n.nightlyPrice]),
    );
  }

  const askQuote = (token: string, listingId: string, checkIn: string, checkOut: string) =>
    request('POST', '/quotes', { token, body: { listingId, checkIn, checkOut, guests: 2 } });

  describe('setting the nights', () => {
    it('prices each night given, answers the listing, and leaves the other nights as they were', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      const reply = await setPrices(id, token, [night(at(1), 20000), night(at(3), 15000)]);
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({ id, nightlyPrice: 12000, status: 'published' });

      expect(await priceOf(id, at(0), at(5))).toEqual({
        [at(0)]: 12000,
        [at(1)]: 20000,
        [at(2)]: 12000,
        [at(3)]: 15000,
        [at(4)]: 12000,
      });
    });

    it('replaces the season an earlier season set for a night it names, and only that night', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      expect((await setSeason(id, token, at(0), at(3), 20000)).status).toBe(200);

      expect((await setPrices(id, token, [night(at(1), 9000)])).status).toBe(200);

      expect(await priceOf(id, at(0), at(3))).toEqual({
        [at(0)]: 20000,
        [at(1)]: 9000,
        [at(2)]: 20000,
      });
    });

    it('takes a night today and a night ahead, but refuses a night before today', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      expect((await setPrices(id, token, [night(day(0), 12000)])).status).toBe(200);
      expect((await setPrices(id, token, [night(day(-1), 12000)])).status).toBe(422);
    });

    it('takes up to 366 nights, and refuses 367 or none at all', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      const nights = (count: number) => Array.from({ length: count }, (_, index) => night(at(index), 15000));

      expect((await setPrices(id, token, nights(366))).status).toBe(200);
      expect(await priceOf(id, at(365), at(366))).toEqual({ [at(365)]: 15000 });
      expect((await setPrices(id, token, nights(367))).status).toBe(422);
      expect((await setPrices(id, token, [])).status).toBe(422);
    });
  });

  describe('all or none', () => {
    it('refuses every night when one is named twice, and sets none', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      const reply = await setPrices(id, token, [night(at(1), 20000), night(at(2), 20000), night(at(1), 30000)]);
      expect(reply.status).toBe(422);
      expect(await priceOf(id, at(0), at(3))).toEqual({
        [at(0)]: 12000,
        [at(1)]: 12000,
        [at(2)]: 12000,
      });
    });

    it('refuses every night when one is before today, and sets none', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      expect((await setPrices(id, token, [night(at(1), 20000), night(day(-3), 20000)])).status).toBe(422);
      expect((await priceOf(id, at(0), at(2)))[at(1)]).toBe(12000);
    });

    it('refuses every night when one is priced under 100 cents, or not in whole cents, and sets none', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      expect((await setPrices(id, token, [night(at(1), 20000), night(at(2), 99)])).status).toBe(422);
      expect((await setPrices(id, token, [night(at(1), 20000), night(at(2), 1500.5)])).status).toBe(422);
      expect((await priceOf(id, at(0), at(3)))[at(1)]).toBe(12000);
      expect((await priceOf(id, at(0), at(3)))[at(2)]).toBe(12000);
    });

    it('refuses every night when one date is not a real date, and sets none', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      expect((await setPrices(id, token, [night(at(1), 20000), night('2027-02-29', 20000)])).status).toBe(422);
      expect((await setPrices(id, token, [night(at(1), 20000), night('tomorrow', 20000)])).status).toBe(422);
      expect((await priceOf(id, at(0), at(3)))[at(1)]).toBe(12000);
    });
  });

  describe('the shape of the request', () => {
    it('refuses a body with prices missing, not a list, or a night with a field missing or mistyped with 400', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      expect((await request('PUT', `/listings/${id}/prices`, { token, body: {} })).status).toBe(400);
      expect((await request('PUT', `/listings/${id}/prices`, { token, body: { prices: 'x' } })).status).toBe(400);
      expect((await setPrices(id, token, [{ date: at(1) }])).status).toBe(400);
      expect((await setPrices(id, token, [{ nightlyPrice: 20000 }])).status).toBe(400);
      expect((await setPrices(id, token, [{ date: at(1), nightlyPrice: '20000' }])).status).toBe(400);
      expect((await setPrices(id, token, ['2027-01-01'])).status).toBe(400);
      expect((await request('PUT', `/listings/${id}/prices`, { token })).status).toBe(400);
    });
  });

  describe('who may set them', () => {
    it('is open to the host, and to a manager of the listing’s organisation, and refused to anyone else', async () => {
      await start();
      const owner = await host();
      const manager = await accountWith('org-manager@example.com', ['host']);
      const otherHost = await host();
      const organisation = (await request('POST', '/organisations', { token: owner, body: { name: 'Harbour Stays' } }))
        .body.id as string;
      expect(
        (
          await request('POST', `/organisations/${organisation}/members`, {
            token: owner,
            body: { email: 'org-manager@example.com', role: 'manager' },
          })
        ).status,
      ).toBeLessThan(300);
      const id = await publishedId(owner);
      const draft = await createdId(owner);
      expect(
        (
          await request('POST', `/listings/${id}/move-to-organisation`, {
            token: owner,
            body: { organisationId: organisation },
          })
        ).status,
      ).toBe(200);

      expect((await setPrices(id, undefined, [night(at(1), 20000)])).status).toBe(401);
      expect((await setPrices(id, await traveller(), [night(at(1), 20000)])).status).toBe(403);
      expect((await setPrices(id, otherHost, [night(at(1), 20000)])).status).toBe(403);
      expect((await setPrices(draft, await traveller(), [night(at(1), 20000)])).status).toBe(404);
      expect((await setPrices(draft, otherHost, [night(at(1), 20000)])).status).toBe(404);
      expect((await setPrices(id, owner, [night(at(1), 20000)])).status).toBe(200);
      expect((await priceOf(id, at(0), at(2)))[at(1)]).toBe(20000);
      expect((await setPrices(draft, owner, [night(at(1), 20000)])).status).toBe(200);
      expect((await setPrices(id, manager, [night(at(2), 21000)])).status).toBe(200);
      expect((await priceOf(id, at(0), at(3)))[at(2)]).toBe(21000);
    });
  });

  describe('an archived listing and what was already given', () => {
    it('is refused on an archived listing with 409, and sets nothing', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      expect((await request('POST', `/listings/${id}/archive`, { token })).status).toBe(200);

      expect((await setPrices(id, token, [night(at(1), 20000)])).status).toBe(409);
      // An archived listing is read by its host only, so the host reads what was set.
      const reading = await request('GET', `/listings/${id}/prices?from=${at(0)}&to=${at(2)}`, { token });
      expect(reading.status).toBe(200);
      expect(reading.body[1]).toEqual({ date: at(1), nightlyPrice: 12000 });
    });

    it('keeps the price a quote was given: a night priced later does not change it', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      const guest = await traveller();

      const asked = await askQuote(guest, id, at(1), at(3));
      expect(asked.status).toBe(201);
      expect((await setPrices(id, token, [night(at(1), 20000), night(at(2), 20000)])).status).toBe(200);

      const read = await request('GET', `/quotes/${asked.body.id}`, { token: guest });
      const nights = read.body.lines.find((line: { label: string }) => line.label === 'Nights');
      expect(nights.amount).toBe(12000 * 2);

      const later = await askQuote(guest, id, at(1), at(3));
      const laterRead = await request('GET', `/quotes/${later.body.id}`, { token: guest });
      expect(laterRead.body.lines.find((line: { label: string }) => line.label === 'Nights').amount).toBe(20000 * 2);
    });
  });
});
