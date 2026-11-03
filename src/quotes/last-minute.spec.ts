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

describe('the last-minute discount in a quote', () => {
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

  const setLastMinute = (id: string, token: string, withinDays: number, percent: number) =>
    request('PUT', `/listings/${id}/last-minute`, { token, body: { withinDays, percent } });
  const setWeekly = (id: string, token: string, weeklyPercent: number, monthlyPercent: number) =>
    request('PUT', `/listings/${id}/discounts`, { token, body: { weeklyPercent, monthlyPercent } });

  /** Gives a quote for a stay of `nights` nights checking in `checkInIn` days from today, and reads it back. */
  async function quoteFor(token: string, listingId: string, nights: number, checkInIn: number, guests = 2) {
    const asked = await request('POST', '/quotes', {
      token,
      body: { listingId, checkIn: day(checkInIn), checkOut: day(checkInIn + nights), guests },
    });
    expect(asked.status).toBe(201);
    const read = await request('GET', `/quotes/${asked.body.id}`, { token });
    expect(read.status).toBe(200);
    return read.body as { id: string; total: number; lines: Line[] };
  }

  const sum = (lines: Line[]) => lines.reduce((total, line) => total + line.amount, 0);
  const labels = (lines: Line[]) => lines.map(line => line.label);

  describe('the discount line', () => {
    it('gives the discount on a stay checking in within the days, as a negative host line, on the nights alone', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      expect((await setLastMinute(id, token, 3, 10)).status).toBe(200);

      const quote = await quoteFor(await traveller(), id, 3, 1);
      // Nights: 3 x 12 000 = 36 000. A tenth of it, 3 600, comes off. The cleaning fee is not discounted.
      expect(quote.lines).toEqual([
        { label: 'Nights', for: 'host', amount: 36000 },
        { label: 'Last-minute discount', for: 'host', amount: -3600 },
        { label: 'Cleaning fee', for: 'host', amount: 2500 },
        { label: 'Tourist tax', for: 'external', amount: 0 },
        { label: 'Platform share', for: 'platform', amount: 0 },
      ]);
      expect(quote.total).toBe(34900);
      expect(quote.total).toBe(sum(quote.lines));
    });

    it('counts a stay checking in today, and one checking in on the last of the days, and no other', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setLastMinute(id, token, 3, 10);
      const stayer = await traveller();

      expect(labels((await quoteFor(stayer, id, 1, 0)).lines)).toContain('Last-minute discount');
      expect(labels((await quoteFor(stayer, id, 1, 3)).lines)).toContain('Last-minute discount');
      expect(labels((await quoteFor(stayer, id, 1, 4)).lines)).not.toContain('Last-minute discount');
    });

    it('gives nothing to a stay checking in later than the days, and nothing when the percentage is 0', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setLastMinute(id, token, 5, 20);
      const stayer = await traveller();
      expect(labels((await quoteFor(stayer, id, 2, 20)).lines)).not.toContain('Last-minute discount');

      await setLastMinute(id, token, 5, 0);
      expect(labels((await quoteFor(stayer, id, 2, 1)).lines)).not.toContain('Last-minute discount');
    });

    it('rounds the discount down to the cent before it is made negative', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token, { nightlyPrice: 12001 });
      await setLastMinute(id, token, 3, 15);

      const quote = await quoteFor(await traveller(), id, 3, 1);
      // Nights: 3 x 12 001 = 36 003. Fifteen per cent of it is 5 400.45, which rounds down to 5 400.
      expect(quote.lines.find(line => line.label === 'Last-minute discount')!.amount).toBe(-5400);
      expect(quote.total).toBe(36003 - 5400 + 2500);
    });

    it('gives only the largest of a stay’s discounts, as one line: the last-minute one when it is larger than the weekly', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWeekly(id, token, 10, 0);
      await setLastMinute(id, token, 3, 20);

      const quote = await quoteFor(await traveller(), id, 7, 2);
      // Nights: 7 x 12 000 = 84 000. Weekly 10 per cent is 8 400; last-minute 20 per cent is 16 800, the larger.
      expect(quote.lines).toEqual([
        { label: 'Nights', for: 'host', amount: 84000 },
        { label: 'Last-minute discount', for: 'host', amount: -16800 },
        { label: 'Cleaning fee', for: 'host', amount: 2500 },
        { label: 'Tourist tax', for: 'external', amount: 0 },
        { label: 'Platform share', for: 'platform', amount: 0 },
      ]);
      expect(quote.total).toBe(69700);
    });

    it('gives the weekly discount when it is the larger of a stay’s two', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWeekly(id, token, 30, 0);
      await setLastMinute(id, token, 3, 10);

      const quote = await quoteFor(await traveller(), id, 7, 2);
      // Weekly 30 per cent of 84 000 is 25 200; last-minute 10 per cent is 8 400. Only the weekly one is given.
      expect(quote.lines.filter(line => line.label.includes('discount'))).toEqual([
        { label: 'Weekly discount', for: 'host', amount: -25200 },
      ]);
      expect(quote.total).toBe(61300);
    });

    it('gives the monthly discount over the last-minute one on a stay of 28 nights when it is the larger', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWeekly(id, token, 0, 20);
      await setLastMinute(id, token, 3, 10);

      const quote = await quoteFor(await traveller(), id, 28, 1);
      // Nights: 28 x 12 000 = 336 000. Monthly 20 per cent is 67 200; last-minute 10 per cent is 33 600.
      expect(quote.lines.filter(line => line.label.includes('discount'))).toEqual([
        { label: 'Monthly discount', for: 'host', amount: -67200 },
      ]);
      expect(quote.total).toBe(336000 - 67200 + 2500);
    });

    it('gives the length discount on a tie with the last-minute one', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWeekly(id, token, 10, 0);
      await setLastMinute(id, token, 3, 10);

      const quote = await quoteFor(await traveller(), id, 7, 1);
      expect(quote.lines.filter(line => line.label.includes('discount'))).toEqual([
        { label: 'Weekly discount', for: 'host', amount: -8400 },
      ]);
    });

    it('gives the last-minute discount alone on a stay too short for the weekly one', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWeekly(id, token, 50, 0);
      await setLastMinute(id, token, 3, 10);

      const quote = await quoteFor(await traveller(), id, 6, 1);
      expect(labels(quote.lines)).toEqual([
        'Nights',
        'Last-minute discount',
        'Cleaning fee',
        'Tourist tax',
        'Platform share',
      ]);
    });

    it('gives the weekly discount alone on a stay checking in beyond the days', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setWeekly(id, token, 10, 0);
      await setLastMinute(id, token, 3, 50);

      const quote = await quoteFor(await traveller(), id, 7, 10);
      expect(quote.lines.filter(line => line.label.includes('discount'))).toEqual([
        { label: 'Weekly discount', for: 'host', amount: -8400 },
      ]);
    });
  });

  describe('what keeps the discount', () => {
    it('keeps a quote and the booking made on it as they were given: a later change does not reach them', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setLastMinute(id, token, 3, 10);
      const stayer = await traveller();

      const quote = await quoteFor(stayer, id, 3, 1);
      expect(labels(quote.lines)).toContain('Last-minute discount');

      await setLastMinute(id, token, 3, 0);
      expect(await request('GET', `/quotes/${quote.id}`, { token: stayer })).toMatchObject({
        status: 200,
        body: { total: quote.total, lines: quote.lines },
      });

      const booked = await request('POST', '/bookings', { token: stayer, body: { quoteId: quote.id } });
      expect(booked.status).toBe(201);
      const booking = await request('GET', `/bookings/${booked.body.id}`, { token: stayer });
      expect(booking.body).toMatchObject({ status: 'confirmed', total: quote.total, lines: quote.lines });
    });
  });
});
