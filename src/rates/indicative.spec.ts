import { createApplication, Application } from '../app';
import { DAY_MS, dateText } from '../dates';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const ADMIN = 'admin@example.com';
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  token: string;
}

interface Found {
  id: string;
  currency: string;
  nightlyPrice: number;
  indicative?: { currency: string; nightlyPrice: number; rate: number };
}

interface Quoted {
  id: string;
  currency: string;
  total: number;
  lines: unknown[];
  indicative?: { currency: string; total: number; rate: number };
  [key: string]: unknown;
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
  const app = await createApplication({ databaseUrl, adminEmails: ADMIN });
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
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

/** A published listing of the host in `currency` (left out when `undefined`), at `nightlyPrice`, in Lisbon. */
async function published(app: Application, owner: Account, currency?: string, nightlyPrice = 12000): Promise<string> {
  const body = { ...DESCRIPTION, nightlyPrice, ...(currency === undefined ? {} : { currency }) };
  const created = await send(app, 'POST', '/listings', body, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return dateText(today + days * DAY_MS);
}

async function setRates(app: Application, admin: Account, rates: Record<string, number>) {
  const response = await send(app, 'PUT', '/admin/rates', { base: 'EUR', rates }, admin.token);
  expect(response.status).toBe(200);
}

/** The search for Lisbon, with `query` added to it, as the listings it finds. */
async function search(app: Application, query = ''): Promise<Found[]> {
  const response = await send(app, 'GET', `/listings?city=Lisbon${query}`);
  expect(response.status).toBe(200);
  return (await response.json()) as Found[];
}

/** A quote for three nights of the listing from 20 days on, in the traveller's name, answered as the quote. */
async function quoteOf(app: Application, guest: Account, listingId: string): Promise<Quoted> {
  const created = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(20), checkOut: daysFromToday(23), guests: 2 },
    guest.token,
  );
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  return read(app, guest, id);
}

async function read(app: Application, guest: Account, id: string, query = ''): Promise<Quoted> {
  const response = await send(app, 'GET', `/quotes/${id}${query}`, undefined, guest.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Quoted;
}

/** The amount of a quote's total in pence or cents, with its own currency's rate, half up, as a check of the rule. */
const halfUp = (amount: number, numerator: number, denominator: number) =>
  Math.floor((2 * amount * numerator + denominator) / (2 * denominator));

describe('a search in another currency', () => {
  it('adds each listing its indicative nightly price and rate, and keeps the same listings in the same order', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['host']);
    const owner = await account(app, 'host@example.com', ['host']);
    const euros = await published(app, owner, undefined, 12000);
    const pounds = await published(app, owner, 'GBP', 10000);
    const yen = await published(app, owner, 'JPY', 16000);
    await setRates(app, admin, { GBP: 0.85, JPY: 160 });

    const plain = await search(app);
    const shown = await search(app, '&display=GBP');
    expect(shown.map(found => found.id)).toEqual(plain.map(found => found.id));

    const byId = new Map(shown.map(found => [found.id, found]));
    // A euro listing: 12,000 euro cents is 10,200 pence, at 0.85 pounds to the euro.
    expect(byId.get(euros)?.indicative).toEqual({ currency: 'GBP', nightlyPrice: 10200, rate: 0.85 });
    // A yen listing: 16,000 yen is 100 euros, which is 85 pounds, so 8,500 pence; a yen buys 0.005313 pounds (half up).
    expect(byId.get(yen)?.indicative).toEqual({ currency: 'GBP', nightlyPrice: 8500, rate: 0.005313 });
    // A pound listing, shown in pounds, has no indicative price: the display is its own currency.
    expect(byId.get(pounds)).not.toHaveProperty('indicative');
    // The listing itself keeps its own price and currency.
    expect(byId.get(euros)).toMatchObject({ currency: 'EUR', nightlyPrice: 12000 });
  });

  it('shows the pound listing in euros, at the rate of a pound, rounded half up once', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['host']);
    const owner = await account(app, 'host@example.com', ['host']);
    const pounds = await published(app, owner, 'GBP', 10000);
    await setRates(app, admin, { GBP: 0.85 });

    const [found] = await search(app, '&display=EUR');
    expect(found.id).toBe(pounds);
    // 10,000 pence is 117.6470588 euros: 11,765 euro cents; a pound buys 1.176471 euros.
    expect(found.indicative).toEqual({ currency: 'EUR', nightlyPrice: 11765, rate: 1.176471 });
  });

  it('adds nothing when no rate is set for the display or the listing currency, and nothing without a display', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['host']);
    const owner = await account(app, 'host@example.com', ['host']);
    await published(app, owner, 'JPY', 16000);

    // No rate yet: nothing is shown in yen or euros, and the search answers as it always did.
    for (const query of ['&display=EUR', '&display=JPY']) {
      for (const found of await search(app, query)) {
        expect(found).not.toHaveProperty('indicative');
      }
    }
    await setRates(app, admin, { GBP: 0.85 });
    // Pounds have a rate now, but yen still has none, so a yen listing shown in pounds has no indicative price.
    const [found] = await search(app, '&display=GBP');
    expect(found).not.toHaveProperty('indicative');
    for (const listing of await search(app)) {
      expect(listing).not.toHaveProperty('indicative');
    }
  });

  it('follows the rates of the moment it is read', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['host']);
    const owner = await account(app, 'host@example.com', ['host']);
    const euros = await published(app, owner, undefined, 12000);
    await setRates(app, admin, { GBP: 0.85 });
    expect((await search(app, '&display=GBP')).find(found => found.id === euros)?.indicative?.nightlyPrice).toBe(10200);

    await setRates(app, admin, { GBP: 0.8 });
    expect((await search(app, '&display=GBP')).find(found => found.id === euros)?.indicative?.nightlyPrice).toBe(9600);
  });

  it('is refused (400) for a display that is not one of the four, or given twice', async () => {
    const app = await start();
    for (const query of ['&display=USD', '&display=gbp', '&display=', '&display=GBP&display=JPY']) {
      expect((await send(app, 'GET', `/listings?city=Lisbon${query}`)).status).toBe(400);
    }
  });
});

describe('a quote in another currency', () => {
  it('adds its indicative total, and keeps its lines, total and terms as they were', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['host']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const listing = await published(app, owner, undefined, 12000);
    await setRates(app, admin, { GBP: 0.85 });
    const quote = await quoteOf(app, guest, listing);

    const shown = await read(app, guest, quote.id, '?display=GBP');
    const { indicative, ...terms } = shown;
    expect(terms).toEqual(quote);
    expect(indicative).toEqual({
      currency: 'GBP',
      total: halfUp(quote.total, 85, 100),
      rate: 0.85,
    });
  });

  it('follows the rates of the moment it is read, and its own total never changes', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['host']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const listing = await published(app, owner, undefined, 12000);
    await setRates(app, admin, { GBP: 0.85 });
    const quote = await quoteOf(app, guest, listing);

    await setRates(app, admin, { GBP: 0.5 });
    const shown = await read(app, guest, quote.id, '?display=GBP');
    expect(shown.total).toBe(quote.total);
    expect(shown.indicative).toEqual({ currency: 'GBP', total: halfUp(quote.total, 50, 100), rate: 0.5 });
  });

  it('is absent without a display, in the quote currency, or without a rate', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['host']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const listing = await published(app, owner, undefined, 12000);
    const quote = await quoteOf(app, guest, listing);

    expect(await read(app, guest, quote.id)).not.toHaveProperty('indicative');
    expect(await read(app, guest, quote.id, '?display=EUR')).not.toHaveProperty('indicative');
    expect(await read(app, guest, quote.id, '?display=GBP')).not.toHaveProperty('indicative');

    await setRates(app, admin, { GBP: 0.85 });
    expect(await read(app, guest, quote.id, '?display=CHF')).not.toHaveProperty('indicative');
  });

  it('is refused (400) for a display that is not one of the four, and the quote is not read', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const listing = await published(app, owner, undefined, 12000);
    const quote = await quoteOf(app, guest, listing);

    const response = await send(app, 'GET', `/quotes/${quote.id}?display=USD`, undefined, guest.token);
    expect(response.status).toBe(400);
  });
});
