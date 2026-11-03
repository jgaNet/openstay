import { testDatabaseUrl } from '../testing/test-database';
import { Application, createApplication } from '../app';
import type { QuoteLine } from './quote';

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

/** `YYYY-MM-DD` for the day `days` after today, in UTC: quotes are only given from today on. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('a promotion code on a quote', () => {
  let app: Application;
  let host: Signed;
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

  /** A published listing with the given long-stay discounts, and no other. */
  async function publishedListing(weeklyPercent = 0, monthlyPercent = 0): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/discounts`, { weeklyPercent, monthlyPercent }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  async function createCode(listingId: string, code: string, percent: number, uses = 5): Promise<void> {
    const created = await send('POST', `/listings/${listingId}/codes`, { code, percent, uses }, host.token);
    expect(created.status).toBe(201);
  }

  /** Asks for a quote of `nights` nights from today, with `code` if given, and reads it back. */
  async function quoteFor(listingId: string, nights: number, code?: unknown) {
    const created = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(10), checkOut: dayFromToday(10 + nights), guests: 1, code },
      traveller.token,
    );
    expect(created.status).toBe(201);
    return (await send('GET', `/quotes/${created.body.id}`, undefined, traveller.token)).body;
  }

  const discountLines = (lines: QuoteLine[]) => lines.filter(line => line.label.endsWith('discount'));

  beforeEach(async () => {
    app = await createApplication({ databaseUrl: await testDatabaseUrl() });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  it('gives its discount as a line of its own, named, after the nights, and keeps the code in capitals', async () => {
    const listingId = await publishedListing();
    await createCode(listingId, 'SAVE10', 10);

    const quote = await quoteFor(listingId, 10, 'save10');
    // 10 nights at 12 000 cents: 120 000 cents of nights, 10 % of them off.
    expect(quote.code).toBe('SAVE10');
    expect(quote.lines.map((line: QuoteLine) => line.label)).toEqual([
      'Nights',
      'Promotion discount',
      'Cleaning fee',
      'Tourist tax',
      'OpenStay fee',
    ]);
    expect(discountLines(quote.lines)).toEqual([{ label: 'Promotion discount', for: 'host', amount: -12000 }]);
    expect(quote.total).toBe(120000 + 2500 - 12000);
  });

  it('gives the code’s discount in place of a smaller long-stay one: the largest only', async () => {
    const listingId = await publishedListing(5, 0);
    await createCode(listingId, 'BIG15', 15);

    const quote = await quoteFor(listingId, 7, 'BIG15');
    expect(quote.code).toBe('BIG15');
    expect(discountLines(quote.lines)).toEqual([{ label: 'Promotion discount', for: 'host', amount: -12600 }]);
  });

  it('keeps the long-stay discount, and gives the quote no code, when the code is smaller', async () => {
    const listingId = await publishedListing(10, 0);
    await createCode(listingId, 'SMALL5', 5);

    const quote = await quoteFor(listingId, 7, 'SMALL5');
    expect(quote.code).toBeNull();
    expect(discountLines(quote.lines)).toEqual([{ label: 'Weekly discount', for: 'host', amount: -8400 }]);
  });

  it('keeps the long-stay discount on a tie with the code, and gives no code', async () => {
    const listingId = await publishedListing(10, 0);
    await createCode(listingId, 'TIE10', 10);

    const quote = await quoteFor(listingId, 7, 'TIE10');
    expect(quote.code).toBeNull();
    expect(discountLines(quote.lines)).toEqual([{ label: 'Weekly discount', for: 'host', amount: -8400 }]);
  });

  it('competes with the last-minute discount too: the largest of the three is the one given', async () => {
    const listingId = await publishedListing(5, 0);
    await send('PUT', `/listings/${listingId}/last-minute`, { withinDays: 30, percent: 20 }, host.token);

    await createCode(listingId, 'MID15', 15);
    const beaten = await quoteFor(listingId, 3, 'MID15');
    expect(beaten.code).toBeNull();
    expect(discountLines(beaten.lines)).toEqual([{ label: 'Last-minute discount', for: 'host', amount: -7200 }]);

    await createCode(listingId, 'TOP25', 25);
    const top = await quoteFor(listingId, 3, 'TOP25');
    expect(top.code).toBe('TOP25');
    expect(discountLines(top.lines)).toEqual([{ label: 'Promotion discount', for: 'host', amount: -9000 }]);
  });

  it('gives the code with no long-stay discount declared at all, and none for a stay it does not reach', async () => {
    const listingId = await publishedListing();
    await createCode(listingId, 'PLAIN20', 20);
    const quote = await quoteFor(listingId, 2, 'plain20');
    expect(quote.code).toBe('PLAIN20');
    expect(discountLines(quote.lines)).toEqual([{ label: 'Promotion discount', for: 'host', amount: -4800 }]);
  });

  it('refuses a quote with an unknown code, and one of another listing, with 422', async () => {
    const listingId = await publishedListing();
    const other = await publishedListing();
    await createCode(other, 'ELSEWHERE', 10);

    const unknown = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(10), checkOut: dayFromToday(12), guests: 1, code: 'NOPE1234' },
      traveller.token,
    );
    expect(unknown.status).toBe(422);

    const elsewhere = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(10), checkOut: dayFromToday(12), guests: 1, code: 'ELSEWHERE' },
      traveller.token,
    );
    expect(elsewhere.status).toBe(422);
  });

  it('refuses a code that is not a string with 400', async () => {
    const listingId = await publishedListing();
    await createCode(listingId, 'NUMBERS1', 10);
    const reply = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(10), checkOut: dayFromToday(12), guests: 1, code: 1234 },
      traveller.token,
    );
    expect(reply.status).toBe(400);
  });

  it('gives a quote with no code, and one with null, a null code and no promotion line', async () => {
    const listingId = await publishedListing(0, 0);
    await createCode(listingId, 'UNUSED10', 10);
    const none = await quoteFor(listingId, 5);
    const withNull = await quoteFor(listingId, 5, null);
    for (const quote of [none, withNull]) {
      expect(quote.code).toBeNull();
      expect(discountLines(quote.lines)).toEqual([]);
      expect(quote.total).toBe(5 * 12000 + 2500);
    }
  });

  it('keeps the code a quote was given with: a later quote for the same stay is priced at the code as it was', async () => {
    const listingId = await publishedListing();
    await createCode(listingId, 'ONCE10', 10);
    const quote = await quoteFor(listingId, 4, 'ONCE10');
    const again = (await send('GET', `/quotes/${quote.id}`, undefined, traveller.token)).body;
    expect(again.code).toBe('ONCE10');
    expect(again.total).toBe(4 * 12000 + 2500 - 4800);
  });
});
