import { Application, createApplication } from '../app';
import { DEFAULT_QUOTE_TTL_SECONDS, quoteTtlFromEnvironment } from './quotes';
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

describe('quotes', () => {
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

  async function start(options: { quoteTtlSeconds?: number } = {}): Promise<Application> {
    app = await createApplication({ databaseUrl: testDatabase.url, ...options });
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

  const ask = (token: string | undefined, body: Record<string, unknown>) => request('POST', '/quotes', { token, body });

  /** A quote for a stay of `nights` nights starting `startsIn` days from today. */
  const stay = (listingId: string, { startsIn = 10, nights = 3, guests = 2 } = {}) => ({
    listingId,
    checkIn: daysFromToday(startsIn),
    checkOut: daysFromToday(startsIn + nights),
    guests,
  });

  /** Asks for a quote and returns the quote as it is read back. */
  async function quoteFor(token: string, body: Record<string, unknown>): Promise<Reply> {
    const asked = await ask(token, body);
    expect(asked.status).toBe(201);
    return request('GET', `/quotes/${asked.body.id}`, { token });
  }

  describe('the lines of a quote', () => {
    it('names the nights, the cleaning fee, the tourist tax and the platform share, in that order', async () => {
      await start();
      const hostToken = await host();
      const listing = await publishedListing(hostToken, {}, 300);
      const token = await traveller();

      const read = await quoteFor(token, stay(listing, { nights: 3, guests: 2 }));
      expect(read.status).toBe(200);
      expect(read.body).toEqual({
        id: expect.any(String),
        listingId: listing,
        checkIn: daysFromToday(10),
        checkOut: daysFromToday(13),
        guests: 2,
        nights: 3,
        lines: [
          { label: 'Nights', for: 'host', amount: 36000 },
          { label: 'Cleaning fee', for: 'host', amount: 2500 },
          { label: 'Tourist tax', for: 'external', amount: 1800 },
          { label: 'Platform share', for: 'platform', amount: 0 },
        ],
        nightlyPrices: [
          { date: daysFromToday(10), price: 12000 },
          { date: daysFromToday(11), price: 12000 },
          { date: daysFromToday(12), price: 12000 },
        ],
        total: 40300,
        cancellationPolicy: 'moderate',
        houseRules: UNDECLARED_HOUSE_RULES,
        validUntil: expect.any(String),
        code: null,
      });
    });

    it('makes the total the sum of the lines', async () => {
      await start();
      const listing = await publishedListing(await host(), { nightlyPrice: 9950, cleaningFee: 0 }, 125);
      const quote = (await quoteFor(await traveller(), stay(listing, { nights: 4, guests: 3 }))).body;
      const sum = quote.lines.reduce((total: number, line: { amount: number }) => total + line.amount, 0);
      expect(quote.total).toBe(sum);
      expect(quote.total).toBe(4 * 9950 + 0 + 3 * 4 * 125);
    });

    it('keeps the tourist tax line at 0 when the host has declared none', async () => {
      await start();
      const listing = await publishedListing(await host());
      const quote = (await quoteFor(await traveller(), stay(listing))).body;
      expect(quote.lines).toContainEqual({ label: 'Tourist tax', for: 'external', amount: 0 });
      expect(quote.total).toBe(3 * 12000 + 2500);
    });

    it('has exactly one platform line, and its amount is 0', async () => {
      await start();
      const listing = await publishedListing(await host(), {}, 500);
      const quote = (await quoteFor(await traveller(), stay(listing, { guests: 4 }))).body;
      const platform = quote.lines.filter((line: { for: string }) => line.for === 'platform');
      expect(platform).toEqual([{ label: 'Platform share', for: 'platform', amount: 0 }]);
    });

    it('shows the cancellation policy the listing has when the quote is given', async () => {
      await start();
      const listing = await publishedListing(await host(), { cancellationPolicy: 'strict' });
      const quote = (await quoteFor(await traveller(), stay(listing))).body;
      expect(quote.cancellationPolicy).toBe('strict');
    });
  });

  describe('the nights of a quote', () => {
    it('lists each night of the stay in date order, at the listing price when no season prices it', async () => {
      await start();
      const listing = await publishedListing(await host());
      const quote = (await quoteFor(await traveller(), stay(listing, { nights: 3 }))).body;
      expect(quote.nightlyPrices).toEqual([
        { date: daysFromToday(10), price: 12000 },
        { date: daysFromToday(11), price: 12000 },
        { date: daysFromToday(12), price: 12000 },
      ]);
    });

    it('prices each night at its season, where one prices it, and the listing price elsewhere', async () => {
      await start();
      const token = await host();
      const listing = await publishedListing(token);
      expect(
        (
          await request('POST', `/listings/${listing}/seasonal-prices`, {
            token,
            body: { from: daysFromToday(11), to: daysFromToday(12), nightlyPrice: 20000 },
          })
        ).status,
      ).toBe(200);
      const quote = (await quoteFor(await traveller(), stay(listing, { nights: 3 }))).body;
      expect(quote.nightlyPrices).toEqual([
        { date: daysFromToday(10), price: 12000 },
        { date: daysFromToday(11), price: 20000 },
        { date: daysFromToday(12), price: 12000 },
      ]);
    });

    it('adds up to the amount of the nights line', async () => {
      await start();
      const token = await host();
      const listing = await publishedListing(token);
      await request('POST', `/listings/${listing}/seasonal-prices`, {
        token,
        body: { from: daysFromToday(10), to: daysFromToday(12), nightlyPrice: 9950 },
      });
      const quote = (await quoteFor(await traveller(), stay(listing, { nights: 4 }))).body;
      const nightsLine = quote.lines.find((line: { label: string }) => line.label === 'Nights');
      const sum = quote.nightlyPrices.reduce((total: number, night: { price: number }) => total + night.price, 0);
      expect(quote.nightlyPrices).toHaveLength(4);
      expect(sum).toBe(nightsLine.amount);
    });

    it('keeps the nights as they were priced when a season is set afterwards', async () => {
      await start();
      const token = await host();
      const listing = await publishedListing(token);
      const travellerToken = await traveller();
      const asked = await ask(travellerToken, stay(listing, { nights: 2 }));
      expect(asked.status).toBe(201);
      await request('POST', `/listings/${listing}/seasonal-prices`, {
        token,
        body: { from: daysFromToday(10), to: daysFromToday(12), nightlyPrice: 30000 },
      });

      const kept = await request('GET', `/quotes/${asked.body.id}`, { token: travellerToken });
      expect(kept.body.nightlyPrices.map((night: { price: number }) => night.price)).toEqual([12000, 12000]);
      const later = await quoteFor(await traveller(), stay(listing, { nights: 2 }));
      expect(later.body.nightlyPrices.map((night: { price: number }) => night.price)).toEqual([30000, 30000]);
    });
  });

  describe('asking for a quote', () => {
    it('answers 201 with only the id of the quote, which reads back', async () => {
      await start();
      const listing = await publishedListing(await host());
      const token = await traveller();
      const asked = await ask(token, stay(listing));
      expect(asked.status).toBe(201);
      expect(Object.keys(asked.body)).toEqual(['id']);
      expect((await request('GET', `/quotes/${asked.body.id}`, { token })).status).toBe(200);
    });

    it('accepts a stay that starts today', async () => {
      await start();
      const listing = await publishedListing(await host());
      expect((await ask(await traveller(), stay(listing, { startsIn: 0 }))).status).toBe(201);
    });

    it('accepts a stay of as many nights as the listing takes, at its shortest and longest', async () => {
      await start();
      const token = await host();
      const listing = await publishedListing(token);
      await request('PUT', `/listings/${listing}/stay-limits`, { token, body: { minNights: 2, maxNights: 5 } });
      const guest = await traveller();
      expect((await ask(guest, stay(listing, { nights: 2 }))).status).toBe(201);
      expect((await ask(guest, stay(listing, { nights: 5 }))).status).toBe(201);
    });
  });

  describe('when a quote is refused', () => {
    it('refuses a listing that is not published as no such listing, to anyone but its host', async () => {
      await start();
      const token = await host();
      const draft = (await request('POST', '/listings', { token, body: DESCRIPTION })).body.id as string;
      const suspended = await publishedListing(token);
      await request('POST', `/listings/${suspended}/suspend`, { token });
      const archived = await publishedListing(token);
      await request('POST', `/listings/${archived}/archive`, { token });

      const guest = await traveller();
      for (const listing of [draft, suspended, archived]) {
        expect((await ask(guest, stay(listing))).status).toBe(404);
      }
    });

    it('refuses a listing that does not exist with 404', async () => {
      await start();
      expect((await ask(await traveller(), stay('no-such-listing'))).status).toBe(404);
    });

    it('refuses the host asking about their own listing with 403', async () => {
      await start();
      const token = await host();
      const listing = await publishedListing(token);
      expect((await ask(token, stay(listing))).status).toBe(403);
    });

    it('refuses no sign-in, and a token that proves nothing, with 401', async () => {
      await start();
      const listing = await publishedListing(await host());
      expect((await ask(undefined, stay(listing))).status).toBe(401);
      expect((await ask('not-a-real-token', stay(listing))).status).toBe(401);
    });

    it('refuses more guests than the listing takes, with 422', async () => {
      await start();
      const listing = await publishedListing(await host(), { capacity: 4 });
      const guest = await traveller();
      expect((await ask(guest, stay(listing, { guests: 5 }))).status).toBe(422);
      expect((await ask(guest, stay(listing, { guests: 4 }))).status).toBe(201);
    });

    it('refuses a stay shorter or longer than the listing takes, with 422', async () => {
      await start();
      const token = await host();
      const listing = await publishedListing(token);
      await request('PUT', `/listings/${listing}/stay-limits`, { token, body: { minNights: 3, maxNights: 5 } });
      const guest = await traveller();
      expect((await ask(guest, stay(listing, { nights: 2 }))).status).toBe(422);
      expect((await ask(guest, stay(listing, { nights: 6 }))).status).toBe(422);
    });

    it('refuses a check-in before today, with 422', async () => {
      await start();
      const listing = await publishedListing(await host());
      expect((await ask(await traveller(), stay(listing, { startsIn: -1 }))).status).toBe(422);
    });

    it('refuses a stay that is not at least one night, with 422', async () => {
      await start();
      const listing = await publishedListing(await host());
      const guest = await traveller();
      expect((await ask(guest, stay(listing, { nights: 0 }))).status).toBe(422);
      expect(
        (
          await ask(guest, {
            listingId: listing,
            checkIn: daysFromToday(10),
            checkOut: daysFromToday(8),
            guests: 1,
          })
        ).status,
      ).toBe(422);
    });

    it('refuses a stay with a night that is blocked, with 409', async () => {
      await start();
      const token = await host();
      const listing = await publishedListing(token);
      await request('POST', `/listings/${listing}/block`, {
        token,
        body: { from: daysFromToday(11), to: daysFromToday(12) },
      });
      const guest = await traveller();
      expect((await ask(guest, stay(listing, { startsIn: 10, nights: 3 }))).status).toBe(409);
      // Checking out on the blocked night is no night of the stay.
      expect((await ask(guest, stay(listing, { startsIn: 9, nights: 2 }))).status).toBe(201);
    });

    it('refuses a body that is missing a field or mistyped with 400, and a value not allowed with 422', async () => {
      await start();
      const listing = await publishedListing(await host());
      const guest = await traveller();
      const valid = stay(listing);
      const missing = [
        ['no listingId', { ...valid, listingId: undefined }],
        ['no checkIn', { ...valid, checkIn: undefined }],
        ['no checkOut', { ...valid, checkOut: undefined }],
        ['no guests', { ...valid, guests: undefined }],
        ['a listingId that is not a string', { ...valid, listingId: 7 }],
        ['guests that is not a number', { ...valid, guests: '2' }],
      ] as const;
      for (const [, body] of missing) {
        expect((await ask(guest, body)).status).toBe(400);
      }
      const notAllowed = [
        ['a checkIn that is not a real date', { ...valid, checkIn: '2027-02-29' }],
        ['a checkOut in the wrong shape', { ...valid, checkOut: '2027/03/05' }],
        ['guests of zero', { ...valid, guests: 0 }],
        ['guests that is not a whole number', { ...valid, guests: 1.5 }],
      ] as const;
      for (const [, body] of notAllowed) {
        expect((await ask(guest, body)).status).toBe(422);
      }
      expect((await request('POST', '/quotes', { token: guest, body: ['not', 'an', 'object'] })).status).toBe(400);
    });
  });

  describe('a quote does not change', () => {
    it('keeps every line, the total and the policy when the host changes the price, fee, tax or policy after', async () => {
      await start();
      const token = await host();
      const listing = await publishedListing(token, {}, 300);
      const guest = await traveller();
      const given = await quoteFor(guest, stay(listing, { nights: 3, guests: 2 }));
      const id = given.body.id as string;

      expect(
        (
          await request('PUT', `/listings/${listing}`, {
            token,
            body: { ...DESCRIPTION, nightlyPrice: 20000, cleaningFee: 9000, cancellationPolicy: 'strict' },
          })
        ).status,
      ).toBe(200);
      expect(
        (await request('PUT', `/listings/${listing}/tourist-tax`, { token, body: { perGuestPerNight: 999 } })).status,
      ).toBe(200);

      expect((await request('GET', `/quotes/${id}`, { token: guest })).body).toEqual(given.body);
      expect((await request('GET', `/listings/${listing}`, { token: guest })).body).toMatchObject({
        nightlyPrice: 20000,
        touristTax: 999,
      });
    });

    it('keeps a quote when the host blocks its nights after it was given', async () => {
      await start();
      const token = await host();
      const listing = await publishedListing(token);
      const guest = await traveller();
      const given = await quoteFor(guest, stay(listing));
      await request('POST', `/listings/${listing}/block`, {
        token,
        body: { from: daysFromToday(10), to: daysFromToday(13) },
      });
      expect((await request('GET', `/quotes/${given.body.id}`, { token: guest })).body).toEqual(given.body);
    });

    it('keeps the quote after a restart on the same file', async () => {
      await start();
      const listing = await publishedListing(await host(), {}, 100);
      const guest = await traveller();
      const given = await quoteFor(guest, stay(listing));
      await app!.stop();
      app = undefined;

      await start();
      expect((await request('GET', `/quotes/${given.body.id}`, { token: guest })).body).toEqual(given.body);
    });
  });

  describe('how long a quote is valid', () => {
    it('is valid for 1800 seconds when no time is set', async () => {
      await start();
      const listing = await publishedListing(await host());
      const token = await traveller();
      const before = Date.now();
      const asked = await ask(token, stay(listing));
      const after = Date.now();
      const validUntil = Date.parse((await request('GET', `/quotes/${asked.body.id}`, { token })).body.validUntil);
      expect(validUntil).toBeGreaterThanOrEqual(before + DEFAULT_QUOTE_TTL_SECONDS * 1000);
      expect(validUntil).toBeLessThanOrEqual(after + DEFAULT_QUOTE_TTL_SECONDS * 1000);
    });

    it('is valid for the number of seconds the application is started with', async () => {
      await start({ quoteTtlSeconds: 60 });
      const listing = await publishedListing(await host());
      const token = await traveller();
      const before = Date.now();
      const asked = await ask(token, stay(listing));
      const validUntil = Date.parse((await request('GET', `/quotes/${asked.body.id}`, { token })).body.validUntil);
      expect(validUntil).toBeGreaterThanOrEqual(before + 60_000);
      expect(validUntil).toBeLessThanOrEqual(Date.now() + 60_000);
    });

    it('reads its time from QUOTE_TTL_SECONDS when the application is not given one', async () => {
      const previous = process.env.QUOTE_TTL_SECONDS;
      process.env.QUOTE_TTL_SECONDS = '120';
      try {
        await start();
      } finally {
        if (previous === undefined) {
          delete process.env.QUOTE_TTL_SECONDS;
        } else {
          process.env.QUOTE_TTL_SECONDS = previous;
        }
      }
      const listing = await publishedListing(await host());
      const token = await traveller();
      const before = Date.now();
      const asked = await ask(token, stay(listing));
      const validUntil = Date.parse((await request('GET', `/quotes/${asked.body.id}`, { token })).body.validUntil);
      expect(validUntil).toBeGreaterThanOrEqual(before + 120_000);
      expect(validUntil).toBeLessThanOrEqual(Date.now() + 120_000);
    });

    it('is 1800 seconds when QUOTE_TTL_SECONDS is not set', () => {
      expect(quoteTtlFromEnvironment(undefined)).toBe(1800);
      expect(quoteTtlFromEnvironment('')).toBe(1800);
    });

    it('reads QUOTE_TTL_SECONDS as a whole number of seconds, 1 or more', () => {
      expect(quoteTtlFromEnvironment('120')).toBe(120);
      for (const value of ['0', '-5', 'soon', '1.5', '1e3', ' 60']) {
        expect(() => quoteTtlFromEnvironment(value)).toThrow('QUOTE_TTL_SECONDS');
      }
    });
  });

  describe('who reads a quote', () => {
    it('lets only the traveller who asked for it read it', async () => {
      await start();
      const listing = await publishedListing(await host());
      const asker = await traveller();
      const asked = await ask(asker, stay(listing));
      const id = asked.body.id as string;

      expect((await request('GET', `/quotes/${id}`, { token: asker })).status).toBe(200);
      expect((await request('GET', `/quotes/${id}`, { token: await traveller() })).status).toBe(404);
    });

    it('hides a quote from the host of its listing', async () => {
      await start();
      const hostToken = await host();
      const listing = await publishedListing(hostToken);
      const asked = await ask(await traveller(), stay(listing));
      expect((await request('GET', `/quotes/${asked.body.id}`, { token: hostToken })).status).toBe(404);
    });

    it('refuses no sign-in with 401, and an unknown quote with 404', async () => {
      await start();
      const listing = await publishedListing(await host());
      const token = await traveller();
      const asked = await ask(token, stay(listing));
      expect((await request('GET', `/quotes/${asked.body.id}`)).status).toBe(401);
      expect((await request('GET', '/quotes/no-such-quote', { token })).status).toBe(404);
    });
  });
});
