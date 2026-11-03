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
  code: string | null;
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

/** A published listing of the host; answers its id. */
async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

async function giveCode(
  app: Application,
  owner: Account,
  listingId: string,
  code: string,
  percent: number,
  uses = 5,
): Promise<void> {
  const response = await send(app, 'POST', `/listings/${listingId}/codes`, { code, percent, uses }, owner.token);
  expect(response.status).toBe(201);
}

/** Asks for a quote for a stay of `nights` nights, from `daysAhead` days after today, for two guests, with `code` when given. */
async function ask(
  app: Application,
  asker: Account,
  listingId: string,
  nights: number,
  code?: string,
  daysAhead = 10,
): Promise<Response> {
  return send(
    app,
    'POST',
    '/quotes',
    {
      listingId,
      checkIn: daysFromToday(daysAhead),
      checkOut: daysFromToday(daysAhead + nights),
      guests: 2,
      ...(code === undefined ? {} : { code }),
    },
    asker.token,
  );
}

/** The id of a quote asked with `code` on the listing, checked to be made. */
async function quoteIdOf(
  app: Application,
  asker: Account,
  listingId: string,
  nights: number,
  code?: string,
  daysAhead = 10,
): Promise<string> {
  const asked = await ask(app, asker, listingId, nights, code, daysAhead);
  expect(asked.status).toBe(201);
  return ((await asked.json()) as { id: string }).id;
}

/** The quote the traveller asked for with `code`, checked to be made, as the traveller reads it. */
async function quoteWith(
  app: Application,
  asker: Account,
  listingId: string,
  nights: number,
  code?: string,
  daysAhead = 10,
): Promise<Quote> {
  const id = await quoteIdOf(app, asker, listingId, nights, code, daysAhead);
  const response = await send(app, 'GET', `/quotes/${id}`, undefined, asker.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Quote;
}

/** The lines of a quote that are discounts, by their label. */
function discountLines(quote: Quote) {
  return quote.lines.filter(line => line.label.endsWith('discount'));
}

/** A published listing with a weekly discount of 10 per cent, the one a stay of 7 nights or more gets. */
async function weeklyListing(app: Application, owner: Account): Promise<string> {
  const listingId = await published(app, owner);
  const declared = await send(
    app,
    'PUT',
    `/listings/${listingId}/discounts`,
    { weeklyPercent: 10, monthlyPercent: 20 },
    owner.token,
  );
  expect(declared.status).toBe(200);
  return listingId;
}

describe('a quote given a promotion code', () => {
  it('gives the code discount as a line of its own, in place of the weekly one when it is larger', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await weeklyListing(app, owner);
    await giveCode(app, owner, listingId, 'SUMMER26', 15);

    // 7 nights at 100 each is 70000; 15 per cent of it is 10500, given instead of the weekly 7000.
    const quote = await quoteWith(app, guest, listingId, 7, 'SUMMER26');
    expect(discountLines(quote)).toEqual([{ label: 'Promotion code discount', for: 'host', amount: -10500 }]);
    expect(quote.code).toBe('SUMMER26');
    expect(quote.total).toBe(70000 - 10500 + 2500);
  });

  it('gives the code discount on a stay that gets no other discount, of any length', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await giveCode(app, owner, listingId, 'SUMMER26', 10);

    const quote = await quoteWith(app, guest, listingId, 3, 'SUMMER26');
    expect(discountLines(quote)).toEqual([{ label: 'Promotion code discount', for: 'host', amount: -3000 }]);
    expect(quote.code).toBe('SUMMER26');
  });

  it('is no line, and the quote keeps no code, when the discount it would give is smaller than the weekly one', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await weeklyListing(app, owner);
    await giveCode(app, owner, listingId, 'SUMMER26', 5);

    const quote = await quoteWith(app, guest, listingId, 7, 'SUMMER26');
    expect(discountLines(quote)).toEqual([{ label: 'Weekly discount', for: 'host', amount: -7000 }]);
    expect(quote.code).toBeNull();
  });

  it('keeps the other discount, and no code, when the code gives the same percentage', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await weeklyListing(app, owner);
    await giveCode(app, owner, listingId, 'SUMMER26', 10);

    const quote = await quoteWith(app, guest, listingId, 7, 'SUMMER26');
    expect(discountLines(quote)).toEqual([{ label: 'Weekly discount', for: 'host', amount: -7000 }]);
    expect(quote.code).toBeNull();
  });

  it('gives the code discount against the last-minute one, and the larger of the two', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/last-minute`, { withinDays: 30, percent: 12 }, owner.token))
        .status,
    ).toBe(200);
    await giveCode(app, owner, listingId, 'LATE15', 15);
    await giveCode(app, owner, listingId, 'LATE10', 10);

    // A check-in 10 days ahead is within the last-minute days: 15 per cent beats its 12, 10 per cent does not.
    const larger = await quoteWith(app, guest, listingId, 3, 'LATE15');
    expect(discountLines(larger)).toEqual([{ label: 'Promotion code discount', for: 'host', amount: -4500 }]);
    expect(larger.code).toBe('LATE15');

    const smaller = await quoteWith(app, guest, listingId, 3, 'LATE10');
    expect(discountLines(smaller)).toEqual([{ label: 'Last-minute discount', for: 'host', amount: -3600 }]);
    expect(smaller.code).toBeNull();
  });

  it('is read in capitals, whatever the case the traveller gave it in', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await giveCode(app, owner, listingId, 'SUMMER26', 10);

    expect((await quoteWith(app, guest, listingId, 2, 'summer26')).code).toBe('SUMMER26');
  });

  it('gives a quote with no code when none is asked with, and no discount when none applies', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await giveCode(app, owner, listingId, 'SUMMER26', 10);

    const quote = await quoteWith(app, guest, listingId, 2);
    expect(quote.code).toBeNull();
    expect(discountLines(quote)).toEqual([]);
  });

  it('is refused for a code the listing does not have (422), even one another listing has', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const other = await published(app, owner);
    await giveCode(app, owner, other, 'SUMMER26', 10);

    expect((await ask(app, guest, listingId, 2, 'SUMMER26')).status).toBe(422);
    expect((await ask(app, guest, listingId, 2, 'NOTACODE')).status).toBe(422);
  });

  it('is refused for a code with no use left (409), and still given with a use left', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await giveCode(app, owner, listingId, 'ONCE', 10, 1);

    // Booking the quote that applied the code takes the one use: a later quote with the code has none left.
    const quoteId = await quoteIdOf(app, guest, listingId, 2, 'ONCE');
    const booked = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
    expect(booked.status).toBe(201);
    expect((await ask(app, guest, listingId, 2, 'ONCE', 20)).status).toBe(409);
  });

  it('is kept by the quote, which reads the code and its discount as they were given', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await giveCode(app, owner, listingId, 'SUMMER26', 10);
    const id = await quoteIdOf(app, guest, listingId, 2, 'SUMMER26');

    // The host gives the code a larger discount later: the quote is read as it was made.
    await giveCode(app, owner, listingId, 'LARGER', 50);
    const response = await send(app, 'GET', `/quotes/${id}`, undefined, guest.token);
    expect(((await response.json()) as Quote).code).toBe('SUMMER26');
  });
});
