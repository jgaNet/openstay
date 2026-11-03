import { DAY_MS } from '../dates';
import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  token: string;
}

interface Quote {
  lines: { label: string; for: string; amount: number }[];
  total: number;
}

let databaseUrl: string;
const started: Application[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
});

async function start(): Promise<Application> {
  const app = await createApplication({ databaseUrl });
  await app.start(0);
  started.push(app);
  return app;
}

async function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application) => account(app, 'host@example.com', ['host']);
const traveller = (app: Application) => account(app, 'traveller@example.com', ['traveller']);

/** A published listing of the host, with the tourist tax per guest and night given (0 when not). */
async function published(app: Application, owner: Account, perGuestPerNight = 0): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  if (perGuestPerNight > 0) {
    const declared = await send(app, 'PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight }, owner.token);
    expect(declared.status).toBe(200);
  }
  return id;
}

async function declareLastMinute(app: Application, id: string, owner: Account, withinDays: number, percent: number) {
  const response = await send(app, 'PUT', `/listings/${id}/last-minute`, { withinDays, percent }, owner.token);
  expect(response.status).toBe(200);
}

async function declareDiscounts(
  app: Application,
  id: string,
  owner: Account,
  weeklyPercent: number,
  monthlyPercent: number,
) {
  const response = await send(app, 'PUT', `/listings/${id}/discounts`, { weeklyPercent, monthlyPercent }, owner.token);
  expect(response.status).toBe(200);
}

/** Asks for a quote for a stay of `nights` nights whose check-in is `inDays` days from today, for two guests; answers its id. */
async function askFor(
  app: Application,
  asker: Account,
  listingId: string,
  inDays: number,
  nights: number,
): Promise<string> {
  const response = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(inDays), checkOut: daysFromToday(inDays + nights), guests: 2 },
    asker.token,
  );
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** The quote as the traveller who asked reads it. */
async function readQuote(app: Application, asker: Account, id: string): Promise<Quote> {
  const response = await send(app, 'GET', `/quotes/${id}`, undefined, asker.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Quote;
}

/** A quote for a stay of `nights` nights starting `inDays` days from today, as the traveller reads it. */
async function quoteFor(
  app: Application,
  asker: Account,
  listingId: string,
  inDays: number,
  nights: number,
): Promise<Quote> {
  return readQuote(app, asker, await askFor(app, asker, listingId, inDays, nights));
}

/** The discount lines of a quote: those whose label ends in "discount". */
function discountLines(quote: Quote) {
  return quote.lines.filter(line => line.label.endsWith('discount'));
}

describe('the last-minute discount on a quote', () => {
  it('is no line when the listing has none declared', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);

    expect(discountLines(await quoteFor(app, guest, listingId, 2, 2))).toEqual([]);
  });

  it('gives its percentage of the nights, as one line, when the check-in is within its days', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 300);
    await declareLastMinute(app, listingId, owner, 7, 20);

    const quote = await quoteFor(app, guest, listingId, 5, 2);
    expect(quote.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 20_000 },
      { label: 'Last-minute discount', for: 'host', amount: -4000 },
      { label: 'Cleaning fee', for: 'host', amount: 2500 },
      { label: 'Tourist tax', for: 'external', amount: 2 * 2 * 300 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ]);
    expect(quote.total).toBe(20_000 - 4000 + 2500 + 1200);
  });

  it('applies to a check-in on the last day of its window, and not to one a day later', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareLastMinute(app, listingId, owner, 7, 20);

    expect(discountLines(await quoteFor(app, guest, listingId, 7, 2))).toEqual([
      { label: 'Last-minute discount', for: 'host', amount: -4000 },
    ]);
    expect(discountLines(await quoteFor(app, guest, listingId, 8, 2))).toEqual([]);
  });

  it('applies to a check-in today, and to one 30 days ahead when the window is 30 days', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareLastMinute(app, listingId, owner, 30, 10);

    expect(discountLines(await quoteFor(app, guest, listingId, 0, 1))).toEqual([
      { label: 'Last-minute discount', for: 'host', amount: -1000 },
    ]);
    expect(discountLines(await quoteFor(app, guest, listingId, 30, 1))).toEqual([
      { label: 'Last-minute discount', for: 'host', amount: -1000 },
    ]);
    expect(discountLines(await quoteFor(app, guest, listingId, 31, 1))).toEqual([]);
  });

  it('applies to a stay of any length, from one night', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareLastMinute(app, listingId, owner, 3, 50);

    expect(discountLines(await quoteFor(app, guest, listingId, 1, 1))).toEqual([
      { label: 'Last-minute discount', for: 'host', amount: -5000 },
    ]);
  });

  it('is rounded down to the cent, on the nights only', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareLastMinute(app, listingId, owner, 7, 15);
    // The one night at 10 007 cents: 15 % of it is 1 501.05 cents, which is 1 501 cents off.
    const season = await send(
      app,
      'POST',
      `/listings/${listingId}/seasonal-prices`,
      { from: daysFromToday(3), to: daysFromToday(4), nightlyPrice: 10_007 },
      owner.token,
    );
    expect(season.status).toBe(200);

    const quote = await quoteFor(app, guest, listingId, 3, 1);
    expect(quote.lines[0]).toEqual({ label: 'Nights', for: 'host', amount: 10_007 });
    expect(discountLines(quote)).toEqual([{ label: 'Last-minute discount', for: 'host', amount: -1501 }]);
  });

  it('is no line at 0 per cent, even though it is declared', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareLastMinute(app, listingId, owner, 7, 0);

    const quote = await quoteFor(app, guest, listingId, 2, 3);
    expect(quote.lines.map(line => line.label)).toEqual(['Nights', 'Cleaning fee', 'Tourist tax', 'Platform share']);
  });

  it('gives only the largest of the weekly and the last-minute discounts, as one line', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareDiscounts(app, listingId, owner, 10, 0);
    await declareLastMinute(app, listingId, owner, 7, 20);

    expect(discountLines(await quoteFor(app, guest, listingId, 2, 7))).toEqual([
      { label: 'Last-minute discount', for: 'host', amount: -14_000 },
    ]);
  });

  it('gives the weekly discount when it is larger than the last-minute one', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareDiscounts(app, listingId, owner, 25, 0);
    await declareLastMinute(app, listingId, owner, 7, 20);

    expect(discountLines(await quoteFor(app, guest, listingId, 2, 7))).toEqual([
      { label: 'Weekly discount', for: 'host', amount: -17_500 },
    ]);
  });

  it('gives the largest against the monthly discount on a stay of 28 nights or more', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareDiscounts(app, listingId, owner, 10, 10);
    await declareLastMinute(app, listingId, owner, 7, 30);

    expect(discountLines(await quoteFor(app, guest, listingId, 2, 28))).toEqual([
      { label: 'Last-minute discount', for: 'host', amount: -84_000 },
    ]);
  });

  it('gives the weekly discount alone when the check-in is beyond the last-minute days', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareDiscounts(app, listingId, owner, 10, 0);
    await declareLastMinute(app, listingId, owner, 7, 30);

    expect(discountLines(await quoteFor(app, guest, listingId, 10, 7))).toEqual([
      { label: 'Weekly discount', for: 'host', amount: -7000 },
    ]);
  });

  it('keeps a quote as it was given: a discount declared afterwards does not change it', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);

    const beforeId = await askFor(app, guest, listingId, 2, 2);
    await declareLastMinute(app, listingId, owner, 7, 20);
    const afterId = await askFor(app, guest, listingId, 2, 2);

    expect(discountLines(await readQuote(app, guest, beforeId))).toEqual([]);
    expect(discountLines(await readQuote(app, guest, afterId))).toEqual([
      { label: 'Last-minute discount', for: 'host', amount: -4000 },
    ]);
  });

  it('is kept by the booking made from the quote, when the host later declares none', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareLastMinute(app, listingId, owner, 7, 20);
    const quoteId = await askFor(app, guest, listingId, 2, 2);

    const booked = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
    expect(booked.status).toBe(201);
    const { id } = (await booked.json()) as { id: string };

    await declareLastMinute(app, listingId, owner, 1, 0);
    const read = (await (await send(app, 'GET', `/bookings/${id}`, undefined, guest.token)).json()) as Quote;
    expect(discountLines(read)).toEqual([{ label: 'Last-minute discount', for: 'host', amount: -4000 }]);
    expect(read.total).toBe(20_000 - 4000 + 2500);
  });
});
