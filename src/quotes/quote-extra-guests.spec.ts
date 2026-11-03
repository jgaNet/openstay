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

describe('the extra-guest fee on a quote', () => {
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

  /** A published listing of the host's, with the given extra guests (none when `extra` is undefined) and discounts. */
  async function publishedListing(
    extra?: { fromGuests: number; perGuestPerNight: number },
    weeklyPercent = 0,
  ): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 300 }, host.token);
    await send('PUT', `/listings/${id}/discounts`, { weeklyPercent, monthlyPercent: 0 }, host.token);
    if (extra !== undefined) {
      await send('PUT', `/listings/${id}/extra-guests`, extra, host.token);
    }
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  /** Asks for a quote of `nights` nights from today, for `guests` guests, and reads it back. */
  async function quoteFor(listingId: string, nights: number, guests: number) {
    const created = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(10), checkOut: dayFromToday(10 + nights), guests },
      traveller.token,
    );
    expect(created.status).toBe(201);
    return (await send('GET', `/quotes/${created.body.id}`, undefined, traveller.token)).body;
  }

  const extraLines = (lines: QuoteLine[]) => lines.filter(line => line.label === 'Extra guests');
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

  it('gives no extra-guest line when the host has declared no extra guests', async () => {
    const quote = await quoteFor(await publishedListing(), 3, 4);
    expect(extraLines(quote.lines)).toEqual([]);
    expect(quote.total).toBe(3 * 12000 + 2500 + 4 * 3 * 300);
  });

  it('gives no extra-guest line for a stay of no more guests than the price includes', async () => {
    const listingId = await publishedListing({ fromGuests: 2, perGuestPerNight: 1500 });
    expect(extraLines((await quoteFor(listingId, 3, 1)).lines)).toEqual([]);
    expect(extraLines((await quoteFor(listingId, 3, 2)).lines)).toEqual([]);
  });

  it('gives no extra-guest line when the fee is 0, even for more guests than included', async () => {
    const listingId = await publishedListing({ fromGuests: 2, perGuestPerNight: 0 });
    expect(extraLines((await quoteFor(listingId, 3, 4)).lines)).toEqual([]);
  });

  it('gives a host line named Extra guests: the extra guests times the nights times the fee', async () => {
    const listingId = await publishedListing({ fromGuests: 2, perGuestPerNight: 1500 });
    // Four guests against two included: two extra, for three nights, at 1 500 cents each.
    const quote = await quoteFor(listingId, 3, 4);
    expect(extraLines(quote.lines)).toEqual([{ label: 'Extra guests', for: 'host', amount: 2 * 3 * 1500 }]);
    expect(quote.total).toBe(3 * 12000 + 9000 + 2500 + 4 * 3 * 300);
  });

  it('charges each guest above the included ones, and only those', async () => {
    const listingId = await publishedListing({ fromGuests: 2, perGuestPerNight: 1500 });
    expect(amountOf((await quoteFor(listingId, 2, 3)).lines, 'Extra guests')).toBe(1 * 2 * 1500);
  });

  it('is after the nights and the discount, and before the cleaning fee, and the total is the sum of the lines', async () => {
    const listingId = await publishedListing({ fromGuests: 2, perGuestPerNight: 1500 }, 10);
    const quote = await quoteFor(listingId, 7, 3);
    expect(quote.lines.map((line: QuoteLine) => line.label)).toEqual([
      'Nights',
      'Weekly discount',
      'Extra guests',
      'Cleaning fee',
      'Tourist tax',
      'OpenStay fee',
    ]);
    expect(quote.total).toBe(quote.lines.reduce((sum: number, line: QuoteLine) => sum + line.amount, 0));
  });

  it('is not discounted: the long-stay discount does not apply to it', async () => {
    const listingId = await publishedListing({ fromGuests: 1, perGuestPerNight: 1000 }, 50);
    const quote = await quoteFor(listingId, 7, 3);
    // Two extra guests for seven nights at 1 000 cents: 14 000, whole, while the nights take 50 % off.
    expect(amountOf(quote.lines, 'Extra guests')).toBe(14000);
    expect(amountOf(quote.lines, 'Weekly discount')).toBe(-42000);
  });

  it('is kept by a quote given before the host changed it, and a later quote has the new one', async () => {
    const listingId = await publishedListing({ fromGuests: 2, perGuestPerNight: 1500 });
    const before = await quoteFor(listingId, 3, 4);
    await send('PUT', `/listings/${listingId}/extra-guests`, { fromGuests: 4, perGuestPerNight: 0 }, host.token);

    const kept = (await send('GET', `/quotes/${before.id}`, undefined, traveller.token)).body;
    expect(kept).toEqual(before);
    expect(extraLines(kept.lines)).toHaveLength(1);

    const later = await quoteFor(listingId, 3, 4);
    expect(extraLines(later.lines)).toEqual([]);
  });
});
