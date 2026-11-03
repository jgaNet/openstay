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

describe('the fee for extra guests in a quote', () => {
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
  async function publishedId(token: string): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  const setExtraGuests = (id: string, token: string, fromGuests: number, perGuestPerNight: number) =>
    request('PUT', `/listings/${id}/extra-guests`, { token, body: { fromGuests, perGuestPerNight } });

  const setDiscounts = (id: string, token: string, weeklyPercent: number, monthlyPercent: number) =>
    request('PUT', `/listings/${id}/discounts`, { token, body: { weeklyPercent, monthlyPercent } });

  /** Gives a quote for `guests` guests and `nights` nights from `first`, and returns it as the traveller reads it back. */
  async function quoteFor(token: string, listingId: string, guests: number, nights: number, first = 0) {
    const asked = await request('POST', '/quotes', {
      token,
      body: { listingId, checkIn: at(first), checkOut: at(first + nights), guests },
    });
    expect(asked.status).toBe(201);
    const read = await request('GET', `/quotes/${asked.body.id}`, { token });
    expect(read.status).toBe(200);
    return read.body as { id: string; total: number; lines: Line[] };
  }

  const lineNamed = (lines: Line[], label: string) => lines.find(line => line.label === label);
  const sum = (lines: Line[]) => lines.reduce((total, line) => total + line.amount, 0);

  describe('the extra-guest line', () => {
    it('gives the host a line for the extra guests: those above fromGuests, times the nights, times the fee', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      expect((await setExtraGuests(id, token, 2, 1500)).status).toBe(200);

      // Four guests, two above the two the price includes, for 3 nights at 1 500 each: 2 x 3 x 1 500 = 9 000.
      const quote = await quoteFor(await traveller(), id, 4, 3);
      expect(quote.lines).toEqual([
        { label: 'Nights', for: 'host', amount: 36000 },
        { label: 'Extra guests', for: 'host', amount: 9000 },
        { label: 'Cleaning fee', for: 'host', amount: 2500 },
        { label: 'Tourist tax', for: 'external', amount: 0 },
        { label: 'Platform share', for: 'platform', amount: 0 },
      ]);
      expect(quote.total).toBe(sum(quote.lines));
      expect(quote.total).toBe(47500);
    });

    it('gives no extra-guest line for a stay of no more guests than fromGuests', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setExtraGuests(id, token, 2, 1500);

      for (const guests of [1, 2]) {
        const quote = await quoteFor(await traveller(), id, guests, 3);
        expect(lineNamed(quote.lines, 'Extra guests')).toBeUndefined();
        expect(quote.total).toBe(3 * 12000 + 2500);
      }
    });

    it('gives no extra-guest line while the fee is not set, and none when it is 0', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      expect(lineNamed((await quoteFor(await traveller(), id, 4, 2)).lines, 'Extra guests')).toBeUndefined();

      await setExtraGuests(id, token, 2, 0);
      expect(lineNamed((await quoteFor(await traveller(), id, 4, 2)).lines, 'Extra guests')).toBeUndefined();
    });

    it('is not discounted: the weekly discount is on the nights alone', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setDiscounts(id, token, 10, 0);
      await setExtraGuests(id, token, 2, 1000);

      // Nights: 7 x 12 000 = 84 000, a tenth off is 8 400. The extra guests: 2 x 7 x 1 000 = 14 000, in full.
      const quote = await quoteFor(await traveller(), id, 4, 7);
      expect(quote.lines.map(line => [line.label, line.amount])).toEqual([
        ['Nights', 84000],
        ['Weekly discount', -8400],
        ['Extra guests', 14000],
        ['Cleaning fee', 2500],
        ['Tourist tax', 0],
        ['Platform share', 0],
      ]);
      expect(quote.total).toBe(92100);
    });

    it('keeps a quote as it was given: a fee set later does not reach it, and a new quote takes the new fee', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      const stayer = await traveller();
      await setExtraGuests(id, token, 2, 1500);

      const before = await quoteFor(stayer, id, 4, 2);
      await setExtraGuests(id, token, 3, 500);
      expect(await request('GET', `/quotes/${before.id}`, { token: stayer })).toMatchObject({
        status: 200,
        body: { total: before.total, lines: before.lines },
      });

      const after = await quoteFor(stayer, id, 4, 2);
      expect(lineNamed(after.lines, 'Extra guests')!.amount).toBe(1 * 2 * 500);
    });

    it('books a quote with its extra-guest line and total, and a host who cancels owes back all of it', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setExtraGuests(id, token, 2, 1500);
      const stayer = await traveller();

      const quote = await quoteFor(stayer, id, 3, 2);
      expect(lineNamed(quote.lines, 'Extra guests')!.amount).toBe(1 * 2 * 1500);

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
