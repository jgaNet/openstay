import { createApplication, Application } from '../app';
import { DAY_MS, dateText } from '../dates';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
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

interface Listed {
  id: string;
  currency: string;
  nightlyPrice: number;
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

async function start(quoteTtlSeconds?: number): Promise<Application> {
  const app = await createApplication({ databaseUrl, adminEmails: 'admin@example.com', quoteTtlSeconds });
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

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);

/** A published listing of the host in `currency` (left out when `undefined`), at `nightlyPrice`. */
async function published(
  app: Application,
  owner: Account,
  currency?: string,
  nightlyPrice = DESCRIPTION.nightlyPrice,
): Promise<string> {
  const body = { ...DESCRIPTION, nightlyPrice, ...(currency === undefined ? {} : { currency }) };
  const created = await send(app, 'POST', '/listings', body, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

async function read(app: Application, id: string): Promise<Listed & { currency: string }> {
  const response = await send(app, 'GET', `/listings/${id}`);
  expect(response.status).toBe(200);
  return (await response.json()) as Listed & { currency: string };
}

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return dateText(today + days * DAY_MS);
}

/** A quote for three nights of the listing from `checkIn` days from today, answered with its id. */
async function quoteOf(app: Application, guest: Account, listingId: string, checkIn = 20): Promise<string> {
  const response = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(checkIn), checkOut: daysFromToday(checkIn + 3), guests: 2 },
    guest.token,
  );
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe("a listing's currency", () => {
  it('is euros when the host names none, and the host may name one of the four', async () => {
    const app = await start();
    const owner = await host(app);
    const plain = await published(app, owner);
    expect((await read(app, plain)).currency).toBe('EUR');

    for (const currency of ['CHF', 'GBP', 'JPY']) {
      const id = await published(app, owner, currency);
      expect((await read(app, id)).currency).toBe(currency);
    }
  });

  it('refuses a currency that is not one of the four, or is in lower case, with 422, and creates nothing', async () => {
    const app = await start();
    const owner = await host(app);
    for (const currency of ['USD', 'eur', '']) {
      const response = await send(app, 'POST', '/listings', { ...DESCRIPTION, currency }, owner.token);
      expect(response.status).toBe(422);
    }
    const mine = (await (await send(app, 'GET', '/listings/mine', undefined, owner.token)).json()) as unknown[];
    expect(mine).toHaveLength(0);
  });

  it('is changed by its host, and the change is read back on the listing', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    const changed = await send(app, 'PUT', `/listings/${id}/currency`, { currency: 'JPY' }, owner.token);
    expect(changed.status).toBe(200);
    expect(((await changed.json()) as { currency: string }).currency).toBe('JPY');
    expect((await read(app, id)).currency).toBe('JPY');
  });

  it('refuses a change to a currency that is not one of the four (422), changing nothing', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    const response = await send(app, 'PUT', `/listings/${id}/currency`, { currency: 'USD' }, owner.token);
    expect(response.status).toBe(422);
    expect((await read(app, id)).currency).toBe('EUR');
  });

  it('is not changed while a quote for the listing is valid, and a change to the same currency is no change', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await published(app, owner);
    await quoteOf(app, guest, id);

    const refused = await send(app, 'PUT', `/listings/${id}/currency`, { currency: 'GBP' }, owner.token);
    expect(refused.status).toBe(409);
    expect((await read(app, id)).currency).toBe('EUR');

    const same = await send(app, 'PUT', `/listings/${id}/currency`, { currency: 'EUR' }, owner.token);
    expect(same.status).toBe(200);
  });

  it('may change once the quote has passed its validity, when no booking was made', async () => {
    const app = await start(1);
    const owner = await host(app);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await published(app, owner);
    await quoteOf(app, guest, id);
    await pause(1100);

    const changed = await send(app, 'PUT', `/listings/${id}/currency`, { currency: 'CHF' }, owner.token);
    expect(changed.status).toBe(200);
    expect((await read(app, id)).currency).toBe('CHF');
  });

  it('is not changed once a booking was made, even when the quote it came from has passed its validity', async () => {
    const app = await start(1);
    const owner = await host(app);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await published(app, owner);
    const quoteId = await quoteOf(app, guest, id);
    expect((await send(app, 'POST', '/bookings', { quoteId }, guest.token)).status).toBe(201);
    await pause(1100);

    const refused = await send(app, 'PUT', `/listings/${id}/currency`, { currency: 'GBP' }, owner.token);
    expect(refused.status).toBe(409);
    expect((await read(app, id)).currency).toBe('EUR');
  });
});

describe('searching by currency', () => {
  it('finds listings in every currency, in the order CHF, EUR, GBP, JPY, each currency by its own price order', async () => {
    const app = await start();
    const owner = await host(app);
    const jpy = await published(app, owner, 'JPY', 10000);
    const eurDear = await published(app, owner, 'EUR', 12000);
    const gbp = await published(app, owner, 'GBP', 9000);
    const chf = await published(app, owner, 'CHF', 15000);
    const eurCheap = await published(app, owner, 'EUR', 11000);

    const found = (await (await send(app, 'GET', '/listings?city=Lisbon')).json()) as Listed[];
    expect(found.map(listing => listing.id)).toEqual([chf, eurCheap, eurDear, gbp, jpy]);
    expect(found.map(listing => listing.currency)).toEqual(['CHF', 'EUR', 'EUR', 'GBP', 'JPY']);
  });

  it('finds only the listings priced in the currency asked, and refuses a currency that is not one of the four', async () => {
    const app = await start();
    const owner = await host(app);
    await published(app, owner, 'EUR');
    const gbp = await published(app, owner, 'GBP');

    const found = (await (await send(app, 'GET', '/listings?city=Lisbon&currency=GBP')).json()) as Listed[];
    expect(found.map(listing => listing.id)).toEqual([gbp]);
    expect((await send(app, 'GET', '/listings?city=Lisbon&currency=USD')).status).toBe(400);
  });

  it('takes the highest price in the currency asked, euros when none is asked, and keeps only listings in that currency', async () => {
    const app = await start();
    const owner = await host(app);
    const eur = await published(app, owner, 'EUR', 11000);
    const gbp = await published(app, owner, 'GBP', 9000);
    await published(app, owner, 'EUR', 13000);

    const euros = (await (await send(app, 'GET', '/listings?city=Lisbon&maxPrice=11500')).json()) as Listed[];
    expect(euros.map(listing => listing.id)).toEqual([eur]);

    const pounds = (await (
      await send(app, 'GET', '/listings?city=Lisbon&currency=GBP&maxPrice=9500')
    ).json()) as Listed[];
    expect(pounds.map(listing => listing.id)).toEqual([gbp]);
    const none = (await (
      await send(app, 'GET', '/listings?city=Lisbon&currency=GBP&maxPrice=8000')
    ).json()) as Listed[];
    expect(none).toEqual([]);
  });
});

describe('a bulk season across currencies', () => {
  it('is refused for every listing named when they are not in one currency, and set when they are', async () => {
    const app = await start();
    const owner = await host(app);
    const euros = await published(app, owner, 'EUR');
    const pounds = await published(app, owner, 'GBP');
    const another = await published(app, owner, 'EUR');
    const season = { from: daysFromToday(40), to: daysFromToday(43), nightlyPrice: 15000 };

    const mixed = await send(
      app,
      'POST',
      '/hosts/me/seasonal-prices',
      { listingIds: [euros, pounds], ...season },
      owner.token,
    );
    expect(mixed.status).toBe(409);

    const same = await send(
      app,
      'POST',
      '/hosts/me/seasonal-prices',
      { listingIds: [euros, another], ...season },
      owner.token,
    );
    expect(same.status).toBe(200);
    const answers = (await same.json()) as { listingId: string }[];
    expect(answers.map(answer => answer.listingId)).toEqual([euros, another]);
  });
});

describe('the currency of quotes and bookings', () => {
  it('is the listing’s, on its quote and on the booking made from it, and a change of dates keeps it', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await published(app, owner, 'GBP', 9000);

    const quoteId = await quoteOf(app, guest, id);
    const quote = (await (await send(app, 'GET', `/quotes/${quoteId}`, undefined, guest.token)).json()) as {
      currency: string;
    };
    expect(quote.currency).toBe('GBP');
    const quotes = (await (await send(app, 'GET', '/quotes/mine', undefined, guest.token)).json()) as {
      id: string;
      currency: string;
    }[];
    expect(quotes.find(listed => listed.id === quoteId)?.currency).toBe('GBP');

    const booked = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
    expect(booked.status).toBe(201);
    const bookingId = ((await booked.json()) as { id: string }).id;
    const booking = (await (await send(app, 'GET', `/bookings/${bookingId}`, undefined, guest.token)).json()) as {
      currency: string;
    };
    expect(booking.currency).toBe('GBP');

    const moved = await send(
      app,
      'POST',
      `/bookings/${bookingId}/change-dates`,
      { checkIn: daysFromToday(30), checkOut: daysFromToday(33) },
      guest.token,
    );
    expect(moved.status).toBe(200);
    expect(((await moved.json()) as { currency: string }).currency).toBe('GBP');

    const versions = (await (
      await send(app, 'GET', `/bookings/${bookingId}/conditions`, undefined, guest.token)
    ).json()) as { currency: string }[];
    expect(versions.map(version => version.currency)).toEqual(['GBP', 'GBP']);
    const ofListing = (await (await send(app, 'GET', `/listings/${id}/bookings`, undefined, owner.token)).json()) as {
      id: string;
      currency: string;
    }[];
    expect(ofListing.find(listed => listed.id === bookingId)?.currency).toBe('GBP');
  });
});
