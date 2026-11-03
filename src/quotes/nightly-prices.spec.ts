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

interface Line {
  label: string;
  for: string;
  amount: number;
}

interface NightlyPrice {
  date: string;
  price: number;
}

interface QuoteBody {
  id: string;
  nights: number;
  nightlyPrices: NightlyPrice[];
  lines: Line[];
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
    body: body === undefined ? undefined : JSON.stringify(body),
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

async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Asks for a quote of the stay from `from` to `to` days from now, as `asker`, and answers the quote as it reads. */
async function quoteOf(app: Application, asker: Account, listingId: string, from: number, to: number) {
  const created = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    asker.token,
  );
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const read = await send(app, 'GET', `/quotes/${id}`, undefined, asker.token);
  expect(read.status).toBe(200);
  return (await read.json()) as QuoteBody;
}

describe('the price of each night on a quote', () => {
  it('lists each night of the stay in date order, at the listing price before any discount', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const asker = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const discounts = await send(
      app,
      'PUT',
      `/listings/${listingId}/discounts`,
      { weeklyPercent: 10, monthlyPercent: 0 },
      owner.token,
    );
    expect(discounts.status).toBe(200);

    const quote = await quoteOf(app, asker, listingId, 10, 17);

    expect(quote.nights).toBe(7);
    expect(quote.nightlyPrices).toEqual(
      [10, 11, 12, 13, 14, 15, 16].map(day => ({ date: daysFromToday(day), price: 10000 })),
    );
    // The weekly discount is on the lines, not on the nightly prices.
    expect(quote.lines).toContainEqual({ label: 'Weekly discount', for: 'host', amount: -7000 });
  });

  it("gives a night the season's price where the host set one, and the listing's price elsewhere", async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const asker = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const season = await send(
      app,
      'POST',
      `/listings/${listingId}/seasonal-prices`,
      { from: daysFromToday(12), to: daysFromToday(13), nightlyPrice: 15000 },
      owner.token,
    );
    expect(season.status).toBe(200);

    const quote = await quoteOf(app, asker, listingId, 10, 13);

    expect(quote.nightlyPrices).toEqual([
      { date: daysFromToday(10), price: 10000 },
      { date: daysFromToday(11), price: 10000 },
      { date: daysFromToday(12), price: 15000 },
    ]);
  });

  it('has prices that add up to the nights line', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const asker = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    await send(
      app,
      'POST',
      `/listings/${listingId}/seasonal-prices`,
      { from: daysFromToday(11), to: daysFromToday(12), nightlyPrice: 13300 },
      owner.token,
    );

    const quote = await quoteOf(app, asker, listingId, 10, 14);

    const nights = quote.lines.find(line => line.label === 'Nights');
    expect(nights?.amount).toBe(10000 + 13300 + 10000 + 10000);
    expect(quote.nightlyPrices.reduce((sum, night) => sum + night.price, 0)).toBe(nights?.amount);
  });

  it('keeps the prices the quote was made with, whatever the host changes afterwards', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const asker = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const made = await quoteOf(app, asker, listingId, 10, 12);
    expect(made.nightlyPrices.map(night => night.price)).toEqual([10000, 10000]);

    const changed = await send(
      app,
      'PUT',
      `/listings/${listingId}`,
      { ...DESCRIPTION, nightlyPrice: 20000 },
      owner.token,
    );
    expect(changed.status).toBe(200);

    // The quote reads as it was made, and a quote made now is priced at the new price.
    const read = await send(app, 'GET', `/quotes/${made.id}`, undefined, asker.token);
    expect(await read.json()).toMatchObject({
      nightlyPrices: [
        { date: daysFromToday(10), price: 10000 },
        { date: daysFromToday(11), price: 10000 },
      ],
    });
    expect((await quoteOf(app, asker, listingId, 20, 22)).nightlyPrices.map(night => night.price)).toEqual([
      20000, 20000,
    ]);
  });
});
