import { testDatabaseUrl } from '../testing/test-database';
import { Application, createApplication } from '../app';
import { refundableAmount } from '../bookings/cancellation';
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

describe('the long-stay discounts on a quote', () => {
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

  /** A published listing of the host's: a 300-cent tourist tax per guest and night, and the given discounts. */
  async function publishedListing(weeklyPercent: number, monthlyPercent: number): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 300 }, host.token);
    await send('PUT', `/listings/${id}/discounts`, { weeklyPercent, monthlyPercent }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  /** Asks for a quote of `nights` nights from today, for `guests` guests, and reads it back. */
  async function quoteFor(listingId: string, nights: number, guests = 1) {
    const created = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(10), checkOut: dayFromToday(10 + nights), guests },
      traveller.token,
    );
    expect(created.status).toBe(201);
    return (await send('GET', `/quotes/${created.body.id}`, undefined, traveller.token)).body;
  }

  const discountLines = (lines: QuoteLine[]) => lines.filter(line => line.label.endsWith('discount'));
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

  it('gives no discount line when the host has declared none', async () => {
    const quote = await quoteFor(await publishedListing(0, 0), 30);
    expect(discountLines(quote.lines)).toEqual([]);
    expect(quote.total).toBe(30 * 12000 + 2500 + 30 * 300);
  });

  it('gives the weekly discount from 7 nights, and none for a stay of 6', async () => {
    const listingId = await publishedListing(10, 0);
    expect(discountLines((await quoteFor(listingId, 6)).lines)).toEqual([]);

    const seven = await quoteFor(listingId, 7);
    expect(discountLines(seven.lines)).toEqual([{ label: 'Weekly discount', for: 'host', amount: -8400 }]);
  });

  it('gives the monthly discount from 28 nights, and the weekly one for 27 nights', async () => {
    const listingId = await publishedListing(10, 25);
    const weekly = await quoteFor(listingId, 27);
    // 27 nights at 12 000 cents: 324 000 cents of nights, 10 % of them.
    expect(discountLines(weekly.lines)).toEqual([{ label: 'Weekly discount', for: 'host', amount: -32400 }]);

    const monthly = await quoteFor(listingId, 28);
    expect(discountLines(monthly.lines)).toEqual([{ label: 'Monthly discount', for: 'host', amount: -84000 }]);
  });

  it('gives the monthly discount alone for a stay of 28 nights or more, and not the weekly one too', async () => {
    const quote = await quoteFor(await publishedListing(10, 20), 30);
    expect(discountLines(quote.lines)).toEqual([{ label: 'Monthly discount', for: 'host', amount: -72000 }]);
  });

  it('is a percentage of the nights only, not of the cleaning fee or the tourist tax', async () => {
    const quote = await quoteFor(await publishedListing(50, 0), 7, 2);
    expect(amountOf(quote.lines, 'Nights')).toBe(7 * 12000);
    expect(amountOf(quote.lines, 'Cleaning fee')).toBe(2500);
    expect(amountOf(quote.lines, 'Tourist tax')).toBe(2 * 7 * 300);
    expect(amountOf(quote.lines, 'Weekly discount')).toBe(-42000);
    expect(quote.total).toBe(84000 + 2500 + 4200 - 42000);
  });

  it('rounds the discount down to the cent before it is made negative: 10 % of 70 007 cents is −7 000', async () => {
    const listingId = await publishedListing(0, 0);
    await send('PUT', `/listings/${listingId}/discounts`, { weeklyPercent: 10, monthlyPercent: 0 }, host.token);
    // Six nights at 10 000 cents and a seventh at 10 007: 70 007 cents of nights.
    await send(
      'POST',
      `/listings/${listingId}/seasonal-prices`,
      { from: dayFromToday(10), to: dayFromToday(16), nightlyPrice: 10000 },
      host.token,
    );
    await send(
      'POST',
      `/listings/${listingId}/seasonal-prices`,
      { from: dayFromToday(16), to: dayFromToday(17), nightlyPrice: 10007 },
      host.token,
    );

    const quote = await quoteFor(listingId, 7);
    expect(amountOf(quote.lines, 'Nights')).toBe(70007);
    expect(amountOf(quote.lines, 'Weekly discount')).toBe(-7000);
  });

  it('is a line of its own after the nights, named, and the total is the sum of the lines', async () => {
    const quote = await quoteFor(await publishedListing(10, 0), 7);
    expect(quote.lines.map((line: QuoteLine) => line.label)).toEqual([
      'Nights',
      'Weekly discount',
      'Cleaning fee',
      'Tourist tax',
      'OpenStay fee',
    ]);
    expect(quote.total).toBe(quote.lines.reduce((sum: number, line: QuoteLine) => sum + line.amount, 0));
  });

  it('gives a stay of nights that cost more in seasons the discount of those nights', async () => {
    const listingId = await publishedListing(10, 0);
    await send(
      'POST',
      `/listings/${listingId}/seasonal-prices`,
      { from: dayFromToday(10), to: dayFromToday(12), nightlyPrice: 20000 },
      host.token,
    );
    const quote = await quoteFor(listingId, 7);
    // Two nights at 20 000 and five at 12 000: 100 000 cents of nights, and 10 % of them.
    expect(amountOf(quote.lines, 'Nights')).toBe(100000);
    expect(amountOf(quote.lines, 'Weekly discount')).toBe(-10000);
  });

  it('is kept by a quote given before the host changed it, and a later quote has the new one', async () => {
    const listingId = await publishedListing(10, 0);
    const before = await quoteFor(listingId, 7);
    await send('PUT', `/listings/${listingId}/discounts`, { weeklyPercent: 0, monthlyPercent: 0 }, host.token);

    const kept = (await send('GET', `/quotes/${before.id}`, undefined, traveller.token)).body;
    expect(kept).toEqual(before);
    expect(discountLines(kept.lines)).toHaveLength(1);

    const later = await quoteFor(listingId, 7);
    expect(discountLines(later.lines)).toEqual([]);
  });

  it('is kept by the booking made from the quote, after the host changed it', async () => {
    const listingId = await publishedListing(10, 0);
    const quote = await quoteFor(listingId, 7);
    await send('PUT', `/listings/${listingId}/discounts`, { weeklyPercent: 50, monthlyPercent: 50 }, host.token);

    const created = await send('POST', '/bookings', { quoteId: quote.id }, traveller.token);
    expect(created.status).toBe(201);
    const booked = (await send('GET', `/bookings/${created.body.id}`, undefined, traveller.token)).body;
    expect(discountLines(booked.lines)).toEqual([{ label: 'Weekly discount', for: 'host', amount: -8400 }]);
    expect(booked.total).toBe(quote.total);
  });

  it('gives a traveller who cancels a refund that takes the discount into account', () => {
    const lines: QuoteLine[] = [
      { label: 'Nights', for: 'host', amount: 84000 },
      { label: 'Weekly discount', for: 'host', amount: -8400 },
      { label: 'Cleaning fee', for: 'host', amount: 2500 },
      { label: 'Tourist tax', for: 'external', amount: 2100 },
      { label: 'OpenStay fee', for: 'platform', amount: 0 },
    ];
    const stay = { lines, total: 80200, cancellationPolicy: 'flexible' as const, checkIn: dayFromToday(10) };
    // Flexible, cancelled a week before: the host's lines all come back, the discounted nights included, and the tax.
    expect(refundableAmount(stay, 'traveller', dayFromToday(3))).toBe(2100 + 84000 - 8400 + 2500);
  });
});
