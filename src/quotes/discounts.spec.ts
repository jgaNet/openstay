import { Application, createApplication } from '../app';
import { newTestDatabase, TestDatabase } from '../test-database';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

interface Line {
  label: string;
  for: string;
  amount: number;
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

/** The first night of every stay the tests ask for is a few days ahead, so a quote for it is never for a past night. */
const at = (night: number) => day(30 + night);

describe('discounts in a quote', () => {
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

  /** Creates a listing for `token`, publishes it and returns its id. */
  async function publishedId(token: string, overrides: Record<string, unknown> = {}): Promise<string> {
    const created = await request('POST', '/listings', { token, body: { ...DESCRIPTION, ...overrides } });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  const setDiscounts = (id: string, token: string, weeklyPercent: number, monthlyPercent: number) =>
    request('PUT', `/listings/${id}/discounts`, { token, body: { weeklyPercent, monthlyPercent } });

  /** Gives a quote for `nights` nights from `first` and returns the quote as the traveller reads it back. */
  async function quoteFor(token: string, listingId: string, nights: number, first = 0, guests = 2) {
    const asked = await request('POST', '/quotes', {
      token,
      body: { listingId, checkIn: at(first), checkOut: at(first + nights), guests },
    });
    expect(asked.status).toBe(201);
    const read = await request('GET', `/quotes/${asked.body.id}`, { token });
    expect(read.status).toBe(200);
    return read.body as { id: string; total: number; lines: Line[]; nightlyPrices: { date: string; price: number }[] };
  }

  const lineNamed = (lines: Line[], label: string) => lines.find(line => line.label === label);
  const sum = (lines: Line[]) => lines.reduce((total, line) => total + line.amount, 0);

  describe('the discount line', () => {
    it('gives a weekly discount on a stay of 7 nights, as a negative host line, on the nights alone', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      expect(
        (await request('PUT', `/listings/${id}/tourist-tax`, { token, body: { perGuestPerNight: 500 } })).status,
      ).toBe(200);
      expect((await setDiscounts(id, token, 10, 20)).status).toBe(200);

      const quote = await quoteFor(await traveller(), id, 7);
      // Nights: 7 x 12 000 = 84 000. A tenth of it, 8 400, comes off. The cleaning fee and the tax are not discounted:
      // the tax is 2 guests x 7 nights x 500.
      expect(quote.lines).toEqual([
        { label: 'Nights', for: 'host', amount: 84000 },
        { label: 'Weekly discount', for: 'host', amount: -8400 },
        { label: 'Cleaning fee', for: 'host', amount: 2500 },
        { label: 'Tourist tax', for: 'external', amount: 7000 },
        { label: 'Platform share', for: 'platform', amount: 0 },
      ]);
      expect(quote.total).toBe(sum(quote.lines));
      expect(quote.total).toBe(85100);
    });

    it('gives no discount line on a stay of 6 nights, and names none', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setDiscounts(id, token, 10, 20);

      const quote = await quoteFor(await traveller(), id, 6);
      expect(quote.lines.map(line => line.label)).toEqual(['Nights', 'Cleaning fee', 'Tourist tax', 'Platform share']);
      expect(quote.total).toBe(6 * 12000 + 2500);
    });

    it('gives the weekly discount on 27 nights, and the monthly one instead on 28', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setDiscounts(id, token, 10, 20);
      const stayer = await traveller();

      const weekly = await quoteFor(stayer, id, 27);
      expect(lineNamed(weekly.lines, 'Weekly discount')).toEqual({
        label: 'Weekly discount',
        for: 'host',
        amount: -32400,
      });
      expect(lineNamed(weekly.lines, 'Monthly discount')).toBeUndefined();

      const monthly = await quoteFor(stayer, id, 28);
      // 28 x 12 000 = 336 000; a fifth of it, 67 200, comes off, and the weekly discount does not apply as well.
      expect(lineNamed(monthly.lines, 'Monthly discount')).toEqual({
        label: 'Monthly discount',
        for: 'host',
        amount: -67200,
      });
      expect(lineNamed(monthly.lines, 'Weekly discount')).toBeUndefined();
      expect(monthly.total).toBe(sum(monthly.lines));
    });

    it('gives no discount on 28 nights when the monthly discount is 0, not the weekly one', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setDiscounts(id, token, 10, 0);

      const quote = await quoteFor(await traveller(), id, 28);
      expect(quote.lines.map(line => line.label)).toEqual(['Nights', 'Cleaning fee', 'Tourist tax', 'Platform share']);
    });

    it('gives no line when the weekly discount is 0 on a stay of 7 nights', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setDiscounts(id, token, 0, 20);

      const quote = await quoteFor(await traveller(), id, 7);
      expect(quote.lines.map(line => line.label)).toEqual(['Nights', 'Cleaning fee', 'Tourist tax', 'Platform share']);
    });

    it('rounds the discount down to the cent before it is made negative', async () => {
      await start();
      const token = await host();
      // Seven nights of 10 001 cents make 70 007 cents of nights. A tenth is 7 000.7, which rounds down to 7 000.
      const id = await publishedId(token, { nightlyPrice: 10001 });
      await setDiscounts(id, token, 10, 0);

      const quote = await quoteFor(await traveller(), id, 7);
      expect(lineNamed(quote.lines, 'Nights')!.amount).toBe(70007);
      expect(lineNamed(quote.lines, 'Weekly discount')!.amount).toBe(-7000);
    });

    it('takes the discount of a stay from its nights as they are priced by a season', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setDiscounts(id, token, 10, 0);
      const season = await request('POST', `/listings/${id}/seasonal-prices`, {
        token,
        body: { from: at(0), to: at(3), nightlyPrice: 20000 },
      });
      expect(season.status).toBe(200);

      // Three nights at 20 000 and four at 12 000 make 108 000; a tenth of it, 10 800, comes off.
      const quote = await quoteFor(await traveller(), id, 7);
      expect(lineNamed(quote.lines, 'Nights')!.amount).toBe(108000);
      expect(lineNamed(quote.lines, 'Weekly discount')!.amount).toBe(-10800);
      // The nights are shown as they were priced, before the discount.
      expect(quote.nightlyPrices.map((night: { price: number }) => night.price)).toEqual([
        20000, 20000, 20000, 12000, 12000, 12000, 12000,
      ]);
    });
  });

  describe('what keeps the discount', () => {
    it('keeps a quote as it was given: a discount set later does not reach it', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      const stayer = await traveller();

      const before = await quoteFor(stayer, id, 7);
      expect(before.lines.map(line => line.label)).not.toContain('Weekly discount');

      await setDiscounts(id, token, 10, 0);
      expect(await request('GET', `/quotes/${before.id}`, { token: stayer })).toMatchObject({
        status: 200,
        body: { total: before.total, lines: before.lines },
      });

      const after = await quoteFor(stayer, id, 7);
      expect(lineNamed(after.lines, 'Weekly discount')!.amount).toBe(-8400);
    });

    it('books a quote with its discount line and total, and a host who cancels owes back all of it', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setDiscounts(id, token, 10, 0);
      const stayer = await traveller();

      const quote = await quoteFor(stayer, id, 7);
      const booked = await request('POST', '/bookings', { token: stayer, body: { quoteId: quote.id } });
      expect(booked.status).toBe(201);

      const booking = await request('GET', `/bookings/${booked.body.id}`, { token: stayer });
      expect(booking.body).toMatchObject({ status: 'confirmed', total: quote.total, lines: quote.lines });

      const cancelled = await request('POST', `/bookings/${booked.body.id}/cancel`, { token });
      expect(cancelled.status).toBe(200);
      const after = await request('GET', `/bookings/${booked.body.id}`, { token });
      expect(after.body).toMatchObject({ status: 'cancelled', refund: { amount: quote.total, status: 'owed' } });
    });
  });
});
