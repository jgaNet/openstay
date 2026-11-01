import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication, Application } from '../app';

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

interface NightPrice {
  date: string;
  nightlyPrice: number;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-seasonal-prices-'));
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
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);

async function createListing(app: Application, owner: Account, body: unknown = DESCRIPTION): Promise<string> {
  const response = await send(app, 'POST', '/listings', body, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** A published listing, made by the host with the description given. */
async function published(app: Application, owner: Account, body: unknown = DESCRIPTION): Promise<string> {
  const id = await createListing(app, owner, body);
  const response = await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token);
  expect(response.status).toBe(200);
  return id;
}

function setSeason(app: Application, id: string, body: unknown, token?: string) {
  return send(app, 'POST', `/listings/${id}/seasonal-prices`, body, token);
}

function clearSeason(app: Application, id: string, body: unknown, token?: string) {
  return send(app, 'POST', `/listings/${id}/seasonal-prices/clear`, body, token);
}

function pricesOf(app: Application, id: string, query: Record<string, string>, viewer?: Account) {
  const text = new URLSearchParams(query).toString();
  return send(app, 'GET', `/listings/${id}/prices?${text}`, undefined, viewer?.token);
}

/** The prices of `from` up to `to`, read as `viewer`, which must see the listing. */
async function pricesFrom(app: Application, id: string, from: string, to: string, viewer?: Account) {
  const response = await pricesOf(app, id, { from, to }, viewer);
  expect(response.status).toBe(200);
  return (await response.json()) as NightPrice[];
}

/** The nights of `from` up to `to`, each at `nightlyPrice`, except those listed in `seasons`. */
function nights(from: string, to: string, nightlyPrice: number, seasons: Record<string, number> = {}): NightPrice[] {
  const result: NightPrice[] = [];
  for (let time = Date.parse(`${from}T00:00:00Z`); time < Date.parse(`${to}T00:00:00Z`); time += 86_400_000) {
    const date = new Date(time).toISOString().slice(0, 10);
    result.push({ date, nightlyPrice: seasons[date] ?? nightlyPrice });
  }
  return result;
}

describe('setting a season', () => {
  it('sets the nightly price of each night of the range, and answers the prices of the range', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    const response = await setSeason(
      app,
      id,
      { from: '2031-08-01', to: '2031-08-04', nightlyPrice: 20000 },
      owner.token,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(nights('2031-08-01', '2031-08-04', 20000));
    expect(await pricesFrom(app, id, '2031-08-01', '2031-08-04', owner)).toEqual(
      nights('2031-08-01', '2031-08-04', 20000),
    );
  });

  it('keeps the listing nightly price for the nights no season sets, in date order', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await setSeason(app, id, { from: '2031-08-02', to: '2031-08-03', nightlyPrice: 30000 }, owner.token);

    expect(await pricesFrom(app, id, '2031-08-01', '2031-08-05')).toEqual(
      nights('2031-08-01', '2031-08-05', 12000, { '2031-08-02': 30000 }),
    );
  });

  it('replaces an earlier season on the nights the two share', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await setSeason(app, id, { from: '2031-08-01', to: '2031-08-10', nightlyPrice: 20000 }, owner.token);
    await setSeason(app, id, { from: '2031-08-05', to: '2031-08-07', nightlyPrice: 35000 }, owner.token);

    expect(await pricesFrom(app, id, '2031-08-01', '2031-08-10')).toEqual(
      nights('2031-08-01', '2031-08-10', 20000, { '2031-08-05': 35000, '2031-08-06': 35000 }),
    );
  });

  it('accepts a range of 365 nights and refuses 366', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    const longest = await setSeason(
      app,
      id,
      { from: '2031-01-01', to: '2032-01-01', nightlyPrice: 15000 },
      owner.token,
    );
    expect(longest.status).toBe(200);
    expect(await longest.json()).toHaveLength(365);

    const tooLong = await setSeason(
      app,
      id,
      { from: '2031-01-01', to: '2032-01-02', nightlyPrice: 15000 },
      owner.token,
    );
    expect(tooLong.status).toBe(422);
  });

  it.each([
    ['a range with no night', { from: '2031-08-04', to: '2031-08-04', nightlyPrice: 20000 }, 422],
    ['a range that ends before it starts', { from: '2031-08-04', to: '2031-08-01', nightlyPrice: 20000 }, 422],
    ['a range of 366 nights', { from: '2031-01-01', to: '2032-01-02', nightlyPrice: 20000 }, 422],
    ['a date that is not real', { from: '2031-02-30', to: '2031-03-02', nightlyPrice: 20000 }, 422],
    ['a date that is not YYYY-MM-DD', { from: '01/08/2031', to: '2031-08-04', nightlyPrice: 20000 }, 422],
    ['a price below 100 cents', { from: '2031-08-01', to: '2031-08-04', nightlyPrice: 99 }, 422],
    ['a price that is not a whole number', { from: '2031-08-01', to: '2031-08-04', nightlyPrice: 150.5 }, 400],
  ])('refuses %s with %i', async (_, body, status) => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect((await setSeason(app, id, body, owner.token)).status).toBe(status);
    expect(await pricesFrom(app, id, '2031-08-01', '2031-08-04')).toEqual(nights('2031-08-01', '2031-08-04', 12000));
  });

  it('accepts a price of exactly 100 cents', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect(
      (await setSeason(app, id, { from: '2031-08-01', to: '2031-08-02', nightlyPrice: 100 }, owner.token)).status,
    ).toBe(200);
    expect(await pricesFrom(app, id, '2031-08-01', '2031-08-02')).toEqual([{ date: '2031-08-01', nightlyPrice: 100 }]);
  });

  it('answers 400 for a body missing a field or with a number sent as text', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect((await setSeason(app, id, { from: '2031-08-01', to: '2031-08-04' }, owner.token)).status).toBe(400);
    expect(
      (await setSeason(app, id, { from: '2031-08-01', to: '2031-08-04', nightlyPrice: '20000' }, owner.token)).status,
    ).toBe(400);
  });

  it('can be set on a draft listing, which its host reads', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await createListing(app, owner);

    expect(
      (await setSeason(app, id, { from: '2031-08-01', to: '2031-08-02', nightlyPrice: 20000 }, owner.token)).status,
    ).toBe(200);
    expect(await pricesFrom(app, id, '2031-08-01', '2031-08-02', owner)).toEqual([
      { date: '2031-08-01', nightlyPrice: 20000 },
    ]);
  });
});

describe('clearing a season', () => {
  it('returns the nights of the range to the listing nightly price, and leaves the others as they were', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await setSeason(app, id, { from: '2031-08-01', to: '2031-08-06', nightlyPrice: 20000 }, owner.token);

    const response = await clearSeason(app, id, { from: '2031-08-03', to: '2031-08-05' }, owner.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(nights('2031-08-03', '2031-08-05', 12000));
    expect(await pricesFrom(app, id, '2031-08-01', '2031-08-06')).toEqual(
      nights('2031-08-01', '2031-08-06', 12000, { '2031-08-01': 20000, '2031-08-02': 20000, '2031-08-05': 20000 }),
    );
  });

  it('clears nights that have no season without changing anything', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect((await clearSeason(app, id, { from: '2031-08-01', to: '2031-08-03' }, owner.token)).status).toBe(200);
    expect(await pricesFrom(app, id, '2031-08-01', '2031-08-03')).toEqual(nights('2031-08-01', '2031-08-03', 12000));
  });

  it('refuses a range that is not valid with 422', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect((await clearSeason(app, id, { from: '2031-08-04', to: '2031-08-01' }, owner.token)).status).toBe(422);
  });
});

describe('reading the prices', () => {
  it('is open to anyone who can see the listing, signed in or not', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await setSeason(app, id, { from: '2031-08-01', to: '2031-08-02', nightlyPrice: 20000 }, owner.token);

    expect((await pricesOf(app, id, { from: '2031-08-01', to: '2031-08-02' })).status).toBe(200);
    const guest = await traveller(app);
    expect(await pricesFrom(app, id, '2031-08-01', '2031-08-02', guest)).toEqual([
      { date: '2031-08-01', nightlyPrice: 20000 },
    ]);
  });

  it('answers 404 for a draft listing to anyone but its host', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await createListing(app, owner);

    expect((await pricesOf(app, id, { from: '2031-08-01', to: '2031-08-02' })).status).toBe(404);
    expect((await pricesOf(app, id, { from: '2031-08-01', to: '2031-08-02' }, await traveller(app))).status).toBe(404);
  });

  it.each([
    ['no dates', {}],
    ['a range with no night', { from: '2031-08-04', to: '2031-08-04' }],
    ['a range of 366 nights', { from: '2031-01-01', to: '2032-01-02' }],
    ['a date that is not real', { from: '2031-02-30', to: '2031-03-02' }],
  ])('answers 400 for %s', async (_, query) => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect((await pricesOf(app, id, query)).status).toBe(400);
  });

  it('answers 404 for a listing that does not exist', async () => {
    const app = await start();
    expect((await pricesOf(app, 'missing', { from: '2031-08-01', to: '2031-08-02' })).status).toBe(404);
  });
});

describe('who may set and clear a season', () => {
  it('refuses a request without a token with 401', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect((await setSeason(app, id, { from: '2031-08-01', to: '2031-08-02', nightlyPrice: 20000 })).status).toBe(401);
    expect((await clearSeason(app, id, { from: '2031-08-01', to: '2031-08-02' })).status).toBe(401);
  });

  it('refuses a signed-in account that is not the host with 403, and changes nothing', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other-host@example.com');
    const guest = await traveller(app);
    const id = await published(app, owner);

    expect(
      (await setSeason(app, id, { from: '2031-08-01', to: '2031-08-02', nightlyPrice: 20000 }, other.token)).status,
    ).toBe(403);
    expect(
      (await setSeason(app, id, { from: '2031-08-01', to: '2031-08-02', nightlyPrice: 20000 }, guest.token)).status,
    ).toBe(403);
    await setSeason(app, id, { from: '2031-08-01', to: '2031-08-02', nightlyPrice: 20000 }, owner.token);
    expect((await clearSeason(app, id, { from: '2031-08-01', to: '2031-08-02' }, guest.token)).status).toBe(403);
    expect(await pricesFrom(app, id, '2031-08-01', '2031-08-02')).toEqual([
      { date: '2031-08-01', nightlyPrice: 20000 },
    ]);
  });

  it('answers 404 to an account that cannot see a draft listing of another host', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other-host@example.com');
    const id = await createListing(app, owner);

    expect(
      (await setSeason(app, id, { from: '2031-08-01', to: '2031-08-02', nightlyPrice: 20000 }, other.token)).status,
    ).toBe(404);
  });

  it('refuses a change to an archived listing with 409', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    expect((await send(app, 'POST', `/listings/${id}/archive`, undefined, owner.token)).status).toBe(200);

    expect(
      (await setSeason(app, id, { from: '2031-08-01', to: '2031-08-02', nightlyPrice: 20000 }, owner.token)).status,
    ).toBe(409);
    expect((await clearSeason(app, id, { from: '2031-08-01', to: '2031-08-02' }, owner.token)).status).toBe(409);
  });
});

describe('the price of a quote', () => {
  /**
   * The month the nights of these quotes fall in: the month of the day 40 days from now, so every stay starts inside the
   * listing's booking window, which takes stays up to a year ahead, and no earlier than today.
   */
  const MONTH = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 8);
  async function quote(app: Application, asker: Account, id: string, checkIn: string, checkOut: string) {
    return send(app, 'POST', '/quotes', { listingId: id, checkIn, checkOut, guests: 2 }, asker.token);
  }

  it("has a nights line that is the sum of each night's own price", async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await published(app, owner);
    await setSeason(app, id, { from: `${MONTH}02`, to: `${MONTH}04`, nightlyPrice: 20000 }, owner.token);

    const response = await quote(app, guest, id, `${MONTH}01`, `${MONTH}05`);
    expect(response.status).toBe(201);
    const { id: quoteId } = (await response.json()) as { id: string };
    const read = (await (await send(app, 'GET', `/quotes/${quoteId}`, undefined, guest.token)).json()) as {
      nights: number;
      lines: { label: string; amount: number }[];
      total: number;
    };

    // Night 1 at 12000, nights 2 and 3 at 20000 each, night 4 at 12000.
    expect(read.nights).toBe(4);
    expect(read.lines.find(line => line.label === 'Nights')?.amount).toBe(12000 + 20000 + 20000 + 12000);
    expect(read.total).toBe(64000 + 2500);
  });

  it('keeps the price it was given when the season changes afterwards', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await published(app, owner);

    const { id: quoteId } = (await (await quote(app, guest, id, `${MONTH}01`, `${MONTH}03`)).json()) as { id: string };
    await setSeason(app, id, { from: `${MONTH}01`, to: `${MONTH}03`, nightlyPrice: 50000 }, owner.token);

    const read = (await (await send(app, 'GET', `/quotes/${quoteId}`, undefined, guest.token)).json()) as {
      lines: { label: string; amount: number }[];
    };
    expect(read.lines.find(line => line.label === 'Nights')?.amount).toBe(24000);
  });

  it('prices cleared nights at the listing nightly price', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await published(app, owner);
    await setSeason(app, id, { from: `${MONTH}01`, to: `${MONTH}03`, nightlyPrice: 50000 }, owner.token);
    await clearSeason(app, id, { from: `${MONTH}01`, to: `${MONTH}03` }, owner.token);

    const { id: quoteId } = (await (await quote(app, guest, id, `${MONTH}01`, `${MONTH}03`)).json()) as { id: string };
    const read = (await (await send(app, 'GET', `/quotes/${quoteId}`, undefined, guest.token)).json()) as {
      lines: { label: string; amount: number }[];
    };
    // Two nights at the nightly price of 12000 each.
    expect(read.lines.find(line => line.label === 'Nights')?.amount).toBe(24000);
  });
});

describe('search', () => {
  it('compares the highest price with the nightly price of the listing, not its seasons', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await setSeason(app, id, { from: '2031-08-01', to: '2031-08-04', nightlyPrice: 50000 }, owner.token);

    const found = await send(app, 'GET', '/listings?city=Lisbon&maxPrice=12000');
    expect(((await found.json()) as { id: string }[]).map(listing => listing.id)).toEqual([id]);
    const above = await send(app, 'GET', '/listings?city=Lisbon&maxPrice=11999');
    expect(await above.json()).toEqual([]);
  });
});
