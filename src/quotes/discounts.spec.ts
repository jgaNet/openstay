import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DAY_MS } from '../dates';
import { createApplication, Application } from '../app';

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

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-discount-quotes-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

async function start(): Promise<Application> {
  const app = await createApplication({ databasePath: join(directory, 'openstay.db') });
  await app.start(0);
  started.push(app);
  return app;
}

function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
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

function declareDiscounts(app: Application, id: string, owner: Account, weeklyPercent: number, monthlyPercent: number) {
  return send(app, 'PUT', `/listings/${id}/discounts`, { weeklyPercent, monthlyPercent }, owner.token);
}

/** Asks for a quote for a stay of `nights` nights, from ten days after today, for two guests; answers its id. */
async function askFor(app: Application, asker: Account, listingId: string, nights: number): Promise<string> {
  const response = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(10), checkOut: daysFromToday(10 + nights), guests: 2 },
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

/** A quote for a stay of `nights` nights, as the traveller reads it. */
async function quoteFor(app: Application, asker: Account, listingId: string, nights: number): Promise<Quote> {
  return readQuote(app, asker, await askFor(app, asker, listingId, nights));
}

function discountLines(quote: Quote) {
  return quote.lines.filter(line => line.label.endsWith('discount'));
}

describe('the discount of a longer stay on a quote', () => {
  it('is no line for a stay shorter than 7 nights, even when a discount is declared', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    expect((await declareDiscounts(app, listingId, owner, 10, 20)).status).toBe(200);

    expect(discountLines(await quoteFor(app, guest, listingId, 6))).toEqual([]);
  });

  it('gives the weekly discount on a stay of 7 nights, and on one up to 27 nights', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareDiscounts(app, listingId, owner, 10, 20);

    const seven = await quoteFor(app, guest, listingId, 7);
    expect(discountLines(seven)).toEqual([{ label: 'Weekly discount', for: 'host', amount: -7000 }]);
    const twentySeven = await quoteFor(app, guest, listingId, 27);
    expect(discountLines(twentySeven)).toEqual([{ label: 'Weekly discount', for: 'host', amount: -27_000 }]);
  });

  it('gives the monthly discount instead of the weekly one on a stay of 28 nights or more', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareDiscounts(app, listingId, owner, 10, 20);

    const twentyEight = await quoteFor(app, guest, listingId, 28);
    expect(discountLines(twentyEight)).toEqual([{ label: 'Monthly discount', for: 'host', amount: -56_000 }]);
  });

  it('gives no discount on a long stay when the monthly one is 0, even if the weekly one is set', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareDiscounts(app, listingId, owner, 10, 0);

    expect(discountLines(await quoteFor(app, guest, listingId, 28))).toEqual([]);
    expect(discountLines(await quoteFor(app, guest, listingId, 10))).toEqual([
      { label: 'Weekly discount', for: 'host', amount: -10_000 },
    ]);
  });

  it('gives no line when the discount for the stay is 0', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareDiscounts(app, listingId, owner, 0, 0);

    const quote = await quoteFor(app, guest, listingId, 30);
    expect(quote.lines.map(line => line.label)).toEqual(['Nights', 'Cleaning fee', 'Tourist tax', 'Platform share']);
  });

  it('applies to the nights only, not to the cleaning fee or the tourist tax, and the total is the sum of the lines', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 300);
    await declareDiscounts(app, listingId, owner, 50, 50);

    const quote = await quoteFor(app, guest, listingId, 7);
    expect(quote.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 70_000 },
      { label: 'Weekly discount', for: 'host', amount: -35_000 },
      { label: 'Cleaning fee', for: 'host', amount: 2500 },
      { label: 'Tourist tax', for: 'external', amount: 2 * 7 * 300 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ]);
    expect(quote.total).toBe(quote.lines.reduce((sum, line) => sum + line.amount, 0));
  });

  it('rounds the discount down to the cent before it is made negative: 10 % of 70 007 cents is −7 000', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareDiscounts(app, listingId, owner, 10, 10);
    // Six nights at 10 000 cents and one at 10 007 cents: the nights come to 70 007 cents.
    const season = await send(
      app,
      'POST',
      `/listings/${listingId}/seasonal-prices`,
      { from: daysFromToday(13), to: daysFromToday(14), nightlyPrice: 10_007 },
      owner.token,
    );
    expect(season.status).toBe(200);

    const quote = await quoteFor(app, guest, listingId, 7);
    expect(quote.lines[0]).toEqual({ label: 'Nights', for: 'host', amount: 70_007 });
    expect(discountLines(quote)).toEqual([{ label: 'Weekly discount', for: 'host', amount: -7000 }]);
  });

  it('keeps a quote as it was given: a discount the host declares afterwards does not change it', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);

    const beforeId = await askFor(app, guest, listingId, 7);
    await declareDiscounts(app, listingId, owner, 50, 50);
    const afterId = await askFor(app, guest, listingId, 7);

    expect(discountLines(await readQuote(app, guest, beforeId))).toEqual([]);
    expect(discountLines(await readQuote(app, guest, afterId))).toEqual([
      { label: 'Weekly discount', for: 'host', amount: -35_000 },
    ]);
  });

  it('is kept by the booking made from the quote, as the booking was accepted', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await declareDiscounts(app, listingId, owner, 10, 10);
    const quoteId = await askFor(app, guest, listingId, 7);

    const booked = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
    expect(booked.status).toBe(201);
    const { id } = (await booked.json()) as { id: string };

    await declareDiscounts(app, listingId, owner, 0, 0);
    const read = (await (await send(app, 'GET', `/bookings/${id}`, undefined, guest.token)).json()) as {
      total: number;
      lines: Quote['lines'];
    };
    expect(discountLines({ lines: read.lines, total: read.total })).toEqual([
      { label: 'Weekly discount', for: 'host', amount: -7000 },
    ]);
    expect(read.total).toBe(70_000 - 7000 + 2500);
  });
});
