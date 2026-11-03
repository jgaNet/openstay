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
  capacity: 6,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

/** `YYYY-MM-DD` for the day `days` after today, in UTC: quotes are only given from today on. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('the last-minute discount on a quote', () => {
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

  interface Terms {
    weeklyPercent?: number;
    monthlyPercent?: number;
    lastMinute?: { withinDays: number; percent: number };
  }

  /** A published listing of the host's, with the long-stay discounts and the last-minute one given. */
  async function publishedListing(terms: Terms = {}): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 300 }, host.token);
    await send(
      'PUT',
      `/listings/${id}/discounts`,
      { weeklyPercent: terms.weeklyPercent ?? 0, monthlyPercent: terms.monthlyPercent ?? 0 },
      host.token,
    );
    if (terms.lastMinute !== undefined) {
      await send('PUT', `/listings/${id}/last-minute`, terms.lastMinute, host.token);
    }
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  /** Asks for a quote of `nights` nights checking in `daysAhead` days from today, for `guests` guests, and reads it back. */
  async function quoteAt(listingId: string, daysAhead: number, nights: number, guests = 2) {
    const created = await send(
      'POST',
      '/quotes',
      {
        listingId,
        checkIn: dayFromToday(daysAhead),
        checkOut: dayFromToday(daysAhead + nights),
        guests,
      },
      traveller.token,
    );
    expect(created.status).toBe(201);
    return (await send('GET', `/quotes/${created.body.id}`, undefined, traveller.token)).body;
  }

  const lastMinuteLines = (lines: QuoteLine[]) => lines.filter(line => line.label === 'Last-minute discount');
  const discountLines = (lines: QuoteLine[]) =>
    lines.filter(line => ['Last-minute discount', 'Weekly discount', 'Monthly discount'].includes(line.label));
  const amountOf = (lines: QuoteLine[], label: string) => lines.find(line => line.label === label)?.amount;

  beforeEach(async () => {
    app = await createApplication({ databaseUrl: await testDatabaseUrl() });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  it('gives no last-minute line when the host has declared none', async () => {
    const quote = await quoteAt(await publishedListing(), 2, 3);
    expect(lastMinuteLines(quote.lines)).toEqual([]);
    expect(quote.total).toBe(3 * 12000 + 2500 + 2 * 3 * 300);
  });

  it('gives a host line named Last-minute discount: the percentage of the nights, rounded down, and negative', async () => {
    const listingId = await publishedListing({ lastMinute: { withinDays: 7, percent: 20 } });
    // Three nights at 12 000 cents: 36 000, and 20 % of that is 7 200 off.
    const quote = await quoteAt(listingId, 3, 3);
    expect(lastMinuteLines(quote.lines)).toEqual([{ label: 'Last-minute discount', for: 'host', amount: -7200 }]);
    expect(quote.total).toBe(3 * 12000 - 7200 + 2500 + 2 * 3 * 300);
  });

  it('applies to a check-in today, and to one exactly the most days ahead, but not to one a day further', async () => {
    const listingId = await publishedListing({ lastMinute: { withinDays: 7, percent: 20 } });
    expect(amountOf((await quoteAt(listingId, 0, 2)).lines, 'Last-minute discount')).toBe(-4800);
    expect(amountOf((await quoteAt(listingId, 7, 2)).lines, 'Last-minute discount')).toBe(-4800);
    expect(lastMinuteLines((await quoteAt(listingId, 8, 2)).lines)).toEqual([]);
  });

  it('is decided by the check-in, not by the length of the stay: a long stay checking in late gets none', async () => {
    const listingId = await publishedListing({ lastMinute: { withinDays: 3, percent: 20 } });
    expect(lastMinuteLines((await quoteAt(listingId, 20, 10)).lines)).toEqual([]);
  });

  it('is a percentage of the nights only, not of the cleaning fee or the tourist tax', async () => {
    const listingId = await publishedListing({ lastMinute: { withinDays: 7, percent: 50 } });
    const quote = await quoteAt(listingId, 1, 2);
    expect(amountOf(quote.lines, 'Last-minute discount')).toBe(-12000);
    expect(amountOf(quote.lines, 'Cleaning fee')).toBe(2500);
    expect(amountOf(quote.lines, 'Tourist tax')).toBe(2 * 2 * 300);
  });

  it('gives no line when the percentage is 0', async () => {
    const listingId = await publishedListing({ lastMinute: { withinDays: 7, percent: 0 } });
    expect(lastMinuteLines((await quoteAt(listingId, 1, 3)).lines)).toEqual([]);
  });

  it('is the one discount of a stay that is larger than its long-stay one, and the long-stay one is not given too', async () => {
    const listingId = await publishedListing({
      weeklyPercent: 10,
      lastMinute: { withinDays: 7, percent: 20 },
    });
    const quote = await quoteAt(listingId, 2, 7);
    expect(discountLines(quote.lines)).toEqual([{ label: 'Last-minute discount', for: 'host', amount: -20 * 840 }]);
  });

  it('is not added to the long-stay one: the weekly discount stays when it is the larger', async () => {
    const listingId = await publishedListing({
      weeklyPercent: 30,
      lastMinute: { withinDays: 7, percent: 20 },
    });
    const quote = await quoteAt(listingId, 2, 7);
    expect(discountLines(quote.lines)).toEqual([{ label: 'Weekly discount', for: 'host', amount: -30 * 840 }]);
  });

  it('goes to the long-stay discount when the two are equal', async () => {
    const listingId = await publishedListing({
      monthlyPercent: 20,
      lastMinute: { withinDays: 7, percent: 20 },
    });
    const quote = await quoteAt(listingId, 2, 28);
    expect(discountLines(quote.lines).map(line => line.label)).toEqual(['Monthly discount']);
  });

  it('gives the last-minute discount to a stay shorter than the weekly one, as the only discount', async () => {
    const listingId = await publishedListing({
      weeklyPercent: 30,
      lastMinute: { withinDays: 7, percent: 20 },
    });
    const quote = await quoteAt(listingId, 2, 3);
    expect(discountLines(quote.lines)).toEqual([{ label: 'Last-minute discount', for: 'host', amount: -20 * 360 }]);
  });

  it('is a line of its own after the nights, before the cleaning fee, and the total is the sum of the lines', async () => {
    const listingId = await publishedListing({ lastMinute: { withinDays: 7, percent: 20 } });
    const quote = await quoteAt(listingId, 2, 3);
    expect(quote.lines.map((line: QuoteLine) => line.label)).toEqual([
      'Nights',
      'Last-minute discount',
      'Cleaning fee',
      'Tourist tax',
      'OpenStay fee',
    ]);
    expect(quote.total).toBe(quote.lines.reduce((sum: number, line: QuoteLine) => sum + line.amount, 0));
  });

  it('is kept by a quote given before the host changed it, and a later quote has the new one', async () => {
    const listingId = await publishedListing({ lastMinute: { withinDays: 7, percent: 20 } });
    const before = await quoteAt(listingId, 2, 3);
    await send('PUT', `/listings/${listingId}/last-minute`, { withinDays: 7, percent: 50 }, host.token);

    const kept = (await send('GET', `/quotes/${before.id}`, undefined, traveller.token)).body;
    expect(kept).toEqual(before);
    expect(amountOf((await quoteAt(listingId, 2, 3)).lines, 'Last-minute discount')).toBe(-18000);
  });

  it('is kept by the booking made from the quote, after the host changed it', async () => {
    const listingId = await publishedListing({ lastMinute: { withinDays: 7, percent: 20 } });
    const quote = await quoteAt(listingId, 2, 3);
    await send('PUT', `/listings/${listingId}/last-minute`, { withinDays: 7, percent: 50 }, host.token);

    const created = await send('POST', '/bookings', { quoteId: quote.id }, traveller.token);
    expect(created.status).toBe(201);
    const booked = (await send('GET', `/bookings/${created.body.id}`, undefined, traveller.token)).body;
    expect(lastMinuteLines(booked.lines)).toEqual([{ label: 'Last-minute discount', for: 'host', amount: -7200 }]);
    expect(booked.total).toBe(quote.total);
  });
});
