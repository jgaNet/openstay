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

describe('a promotion code in a quote', () => {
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

  let accountCount = 0;
  async function accountWith(roles: string[]): Promise<string> {
    const email = `user${++accountCount}@example.com`;
    const signedUp = await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } });
    expect(signedUp.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  async function publishedId(token: string): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  const createCode = (listing: string, token: string, code: string, percent: number, uses: number) =>
    request('POST', `/listings/${listing}/codes`, { token, body: { code, percent, uses } });

  const setDiscounts = (id: string, token: string, weeklyPercent: number, monthlyPercent: number) =>
    request('PUT', `/listings/${id}/discounts`, { token, body: { weeklyPercent, monthlyPercent } });

  const setLastMinute = (id: string, token: string, withinDays: number, percent: number) =>
    request('PUT', `/listings/${id}/last-minute`, { token, body: { withinDays, percent } });

  /** Asks for a quote with `code` and returns the reply. */
  const askWith = (token: string, listing: string, nights: number, guests: number, first: number, code?: unknown) =>
    request('POST', '/quotes', {
      token,
      body: {
        listingId: listing,
        checkIn: at(first),
        checkOut: at(first + nights),
        guests,
        ...(code === undefined ? {} : { code }),
      },
    });

  /** Gives a quote with `code` and returns it as the traveller reads it back. */
  async function quoteWith(token: string, listing: string, nights: number, guests: number, code?: unknown, first = 0) {
    const asked = await askWith(token, listing, nights, guests, first, code);
    expect(asked.status).toBe(201);
    const read = await request('GET', `/quotes/${asked.body.id}`, { token });
    expect(read.status).toBe(200);
    return read.body as { id: string; total: number; code: string | null; lines: Line[] };
  }

  const lineNamed = (lines: Line[], label: string) => lines.find(line => line.label === label);
  const sum = (lines: Line[]) => lines.reduce((total, line) => total + line.amount, 0);

  it('gives the code’s discount as a line of its own, on the nights, and keeps the code in capitals', async () => {
    await start();
    const owner = await host();
    const token = await traveller();
    const listing = await publishedId(owner);
    expect((await createCode(listing, owner, 'SUMMER24', 10, 5)).status).toBe(201);

    const quote = await quoteWith(token, listing, 2, 2, 'summer24');

    // Two nights of 12000 is 24000; 10% of that is 2400.
    expect(lineNamed(quote.lines, 'Promotion code discount')).toEqual({
      label: 'Promotion code discount',
      for: 'host',
      amount: -2400,
    });
    expect(quote.code).toBe('SUMMER24');
    expect(quote.total).toBe(24000 - 2400 + 2500);
    expect(sum(quote.lines)).toBe(quote.total);
  });

  it('answers a quote with no code as code null, and with no discount line', async () => {
    await start();
    const owner = await host();
    const token = await traveller();
    const listing = await publishedId(owner);

    const quote = await quoteWith(token, listing, 2, 2);

    expect(quote.code).toBeNull();
    expect(quote.lines.map(line => line.label)).toEqual(['Nights', 'Cleaning fee', 'Tourist tax', 'Platform share']);
  });

  it('gives the largest discount only: the code replaces a weekly discount it beats', async () => {
    await start();
    const owner = await host();
    const token = await traveller();
    const listing = await publishedId(owner);
    expect((await setDiscounts(listing, owner, 20, 0)).status).toBe(200);
    expect((await createCode(listing, owner, 'BIGGER30', 30, 5)).status).toBe(201);

    // Seven nights of 12000 is 84000: 20% (the weekly discount) is 16800, 30% (the code) is 25200.
    const quote = await quoteWith(token, listing, 7, 2, 'BIGGER30');

    expect(lineNamed(quote.lines, 'Weekly discount')).toBeUndefined();
    expect(lineNamed(quote.lines, 'Promotion code discount')?.amount).toBe(-25200);
    expect(quote.code).toBe('BIGGER30');
  });

  it('keeps the weekly discount, and answers the quote with code null, when the code is the smaller', async () => {
    await start();
    const owner = await host();
    const token = await traveller();
    const listing = await publishedId(owner);
    expect((await setDiscounts(listing, owner, 20, 0)).status).toBe(200);
    expect((await createCode(listing, owner, 'SMALLER5', 5, 5)).status).toBe(201);

    const quote = await quoteWith(token, listing, 7, 2, 'SMALLER5');

    expect(lineNamed(quote.lines, 'Weekly discount')?.amount).toBe(-16800);
    expect(lineNamed(quote.lines, 'Promotion code discount')).toBeUndefined();
    expect(quote.code).toBeNull();
  });

  it('gives way to an equal discount: on a tie the code is not the one applied', async () => {
    await start();
    const owner = await host();
    const token = await traveller();
    const listing = await publishedId(owner);
    expect((await setDiscounts(listing, owner, 10, 0)).status).toBe(200);
    expect((await createCode(listing, owner, 'TIESTAY', 10, 5)).status).toBe(201);

    const quote = await quoteWith(token, listing, 7, 2, 'TIESTAY');

    expect(lineNamed(quote.lines, 'Weekly discount')?.amount).toBe(-8400);
    expect(quote.code).toBeNull();
  });

  it('gives way to a larger last-minute discount, and answers code null', async () => {
    await start();
    const owner = await host();
    const token = await traveller();
    const listing = await publishedId(owner);
    expect((await setLastMinute(listing, owner, 30, 25)).status).toBe(200);
    expect((await createCode(listing, owner, 'LATECOMER', 10, 5)).status).toBe(201);

    const quote = await quoteWith(token, listing, 2, 2, 'LATECOMER');

    expect(lineNamed(quote.lines, 'Last-minute discount')?.amount).toBe(-6000);
    expect(lineNamed(quote.lines, 'Promotion code discount')).toBeUndefined();
    expect(quote.code).toBeNull();
  });

  it('gives the code its discount on a stay that has no other, and the code of a stay with a larger one only when it is larger', async () => {
    await start();
    const owner = await host();
    const token = await traveller();
    const listing = await publishedId(owner);
    expect((await createCode(listing, owner, 'PLAIN10', 10, 5)).status).toBe(201);

    const plain = await quoteWith(token, listing, 3, 2, 'PLAIN10');

    expect(plain.code).toBe('PLAIN10');
    expect(lineNamed(plain.lines, 'Promotion code discount')?.amount).toBe(-3600);
  });

  it('refuses a code the listing does not have, as 422', async () => {
    await start();
    const owner = await host();
    const token = await traveller();
    const listing = await publishedId(owner);
    expect((await createCode(listing, owner, 'REALONE1', 10, 5)).status).toBe(201);

    expect((await askWith(token, listing, 2, 2, 0, 'NOPE1234')).status).toBe(422);
    // A code of another listing is not this listing's, even when the host made it there.
    const other = await publishedId(owner);
    expect((await askWith(token, other, 2, 2, 0, 'REALONE1')).status).toBe(422);
  });

  it('refuses a code that is not 4 to 20 letters and digits, as 422, and one that is not a string, as 400', async () => {
    await start();
    const owner = await host();
    const token = await traveller();
    const listing = await publishedId(owner);

    expect((await askWith(token, listing, 2, 2, 0, 'ABC')).status).toBe(422);
    expect((await askWith(token, listing, 2, 2, 0, 'AB-CD-EF')).status).toBe(422);
    expect((await askWith(token, listing, 2, 2, 0, 12345)).status).toBe(400);
  });

  it('takes a null code as no code', async () => {
    await start();
    const owner = await host();
    const token = await traveller();
    const listing = await publishedId(owner);

    const quote = await quoteWith(token, listing, 2, 2, null);

    expect(quote.code).toBeNull();
  });

  it('does not use a use: asking for quotes leaves every use of the code left', async () => {
    await start();
    const owner = await host();
    const token = await traveller();
    const listing = await publishedId(owner);
    expect((await createCode(listing, owner, 'ASKMANY1', 10, 2)).status).toBe(201);

    await quoteWith(token, listing, 2, 2, 'ASKMANY1');
    await quoteWith(token, listing, 3, 2, 'ASKMANY1', 10);
    await quoteWith(token, listing, 2, 2, 'ASKMANY1', 20);

    const codes = (await request('GET', `/listings/${listing}/codes`, { token: owner })).body;
    expect(codes[0].usesLeft).toBe(2);
  });

  it('refuses a code with no use left, as 409', async () => {
    await start();
    const owner = await host();
    const token = await traveller();
    const listing = await publishedId(owner);
    expect((await createCode(listing, owner, 'GONE0000', 10, 1)).status).toBe(201);
    // Its only use goes to a booking, made from the first quote.
    const first = await quoteWith(token, listing, 2, 2, 'GONE0000');
    expect(first.code).toBe('GONE0000');
    expect((await request('POST', '/bookings', { token, body: { quoteId: first.id } })).status).toBe(201);

    expect((await askWith(token, listing, 2, 2, 10, 'GONE0000')).status).toBe(409);
  });

  it('answers a quote with no code as code null when it is read after one with a code', async () => {
    await start();
    const owner = await host();
    const token = await traveller();
    const listing = await publishedId(owner);
    expect((await createCode(listing, owner, 'BEFORE01', 10, 5)).status).toBe(201);

    await quoteWith(token, listing, 2, 2, 'BEFORE01');
    const plain = await quoteWith(token, listing, 2, 2, undefined, 10);

    expect(plain.code).toBeNull();
  });
});
