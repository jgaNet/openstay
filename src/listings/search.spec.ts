import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApplication, Application } from '../app';
import { openDatabase } from '../database';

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

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-search-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

async function start(databasePath = join(directory, 'openstay.db')): Promise<Application> {
  const app = await createApplication({ databasePath });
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
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Searches with these query fields, given as text; a field left out is not sent. */
function search(app: Application, query: Record<string, string> = {}, token?: string): Promise<Response> {
  const text = new URLSearchParams(query).toString();
  return send(app, 'GET', `/listings${text ? `?${text}` : ''}`, undefined, token);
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

async function step(app: Application, owner: Account, id: string, name: string) {
  const response = await send(app, 'POST', `/listings/${id}/${name}`, undefined, owner.token);
  expect(response.status).toBe(200);
}

/** A published listing, made by the host with these fields. */
async function published(app: Application, owner: Account, body: unknown = DESCRIPTION): Promise<string> {
  const id = await createListing(app, owner, body);
  await step(app, owner, id, 'publish');
  return id;
}

/** Waits long enough that two publishes never share a moment, so their order is the order they were made in. */
const later = () => new Promise(resolve => setTimeout(resolve, 5));

async function idsOf(response: Response): Promise<string[]> {
  expect(response.status).toBe(200);
  return ((await response.json()) as { id: string }[]).map(listing => listing.id);
}

const WEEK = { checkIn: '2026-12-01', checkOut: '2026-12-08' };

describe('who may search, and what they find', () => {
  it('lets anyone search, signed in or not, and finds the published listings in the city', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await published(app, owner);

    expect(await idsOf(await search(app, { city: 'Lisbon' }))).toEqual([id]);
    expect(await idsOf(await search(app, { city: 'Lisbon' }, owner.token))).toEqual([id]);
    expect(await idsOf(await search(app, { city: 'Lisbon' }, guest.token))).toEqual([id]);
  });

  it('answers the fields of a listing as the listing reads them', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    const response = await search(app, { city: 'Lisbon' });
    expect(await response.json()).toEqual([
      {
        id,
        hostId: owner.id,
        ...DESCRIPTION,
        minNights: 1,
        maxNights: 365,
        touristTax: 0,
        discounts: { weeklyPercent: 0, monthlyPercent: 0 },
        bookingMode: 'instant',
        amenities: [],
        houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
        location: null,
        organisationId: null,
        bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
        arrivalDays: {
          checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
          checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
        },
        status: 'published',
      },
    ]);
  });

  it('matches the city whatever its case, and ignores spaces around it', async () => {
    const app = await start();
    const owner = await host(app);
    const lisbon = await published(app, owner, { ...DESCRIPTION, city: 'Lisbon' });
    const evora = await published(app, owner, { ...DESCRIPTION, city: 'Évora' });

    for (const city of ['LISBON', 'lisbon', 'LiSbOn', '  lisbon  ']) {
      expect(await idsOf(await search(app, { city }))).toEqual([lisbon]);
    }
    for (const city of ['Évora', 'évora', 'ÉVORA']) {
      expect(await idsOf(await search(app, { city }))).toEqual([evora]);
    }
  });

  it('does not find the listings of another city', async () => {
    const app = await start();
    const owner = await host(app);
    await published(app, owner, { ...DESCRIPTION, city: 'Porto' });
    expect(await idsOf(await search(app, { city: 'Lisbon' }))).toEqual([]);
  });

  it.each(['draft', 'suspended', 'archived'])('never finds a %s listing', async status => {
    const app = await start();
    const owner = await host(app);
    const id = await createListing(app, owner);
    if (status === 'suspended') {
      await step(app, owner, id, 'publish');
      await step(app, owner, id, 'suspend');
    } else if (status === 'archived') {
      await step(app, owner, id, 'archive');
    }
    expect(await idsOf(await search(app, { city: 'Lisbon' }))).toEqual([]);
    expect(await idsOf(await search(app, { city: 'Lisbon', ...WEEK }, owner.token))).toEqual([]);
  });

  it('finds a listing that the host publishes, and stops finding it once suspended', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    expect(await idsOf(await search(app, { city: 'Lisbon' }))).toEqual([id]);
    await step(app, owner, id, 'suspend');
    expect(await idsOf(await search(app, { city: 'Lisbon' }))).toEqual([]);
  });

  it('answers an empty list when nothing matches', async () => {
    const app = await start();
    const response = await search(app, { city: 'Nowhere' });
    expect(await response.json()).toEqual([]);
  });
});

describe('the guests', () => {
  it('takes 1 guest when the number is not given, so every listing with room for one is found', async () => {
    const app = await start();
    const owner = await host(app);
    const one = await published(app, owner, { ...DESCRIPTION, capacity: 1 });
    const four = await published(app, owner, { ...DESCRIPTION, capacity: 4 });
    expect((await idsOf(await search(app, { city: 'Lisbon' }))).sort()).toEqual([one, four].sort());
    expect((await idsOf(await search(app, { city: 'Lisbon', guests: '1' }))).sort()).toEqual([one, four].sort());
  });

  it('finds only the listings whose capacity takes the guests asked for', async () => {
    const app = await start();
    const owner = await host(app);
    const one = await published(app, owner, { ...DESCRIPTION, capacity: 1 });
    const two = await published(app, owner, { ...DESCRIPTION, capacity: 2 });
    const four = await published(app, owner, { ...DESCRIPTION, capacity: 4 });

    expect((await idsOf(await search(app, { city: 'Lisbon', guests: '2' }))).sort()).toEqual([two, four].sort());
    expect(await idsOf(await search(app, { city: 'Lisbon', guests: '4' }))).toEqual([four]);
    expect(await idsOf(await search(app, { city: 'Lisbon', guests: '5' }))).toEqual([]);
    expect((await idsOf(await search(app, { city: 'Lisbon', guests: '1' }))).sort()).toEqual([one, two, four].sort());
  });

  it.each(['0', '-1', '2.5', 'two', ''])('refuses the number of guests %j with 400', async guests => {
    const app = await start();
    const response = await search(app, { city: 'Lisbon', guests });
    expect(response.status).toBe(400);
  });
});

describe('the dates', () => {
  it('accepts a stay of one night', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    const response = await search(app, { city: 'Lisbon', checkIn: '2026-12-31', checkOut: '2027-01-01' });
    expect(await idsOf(response)).toEqual([id]);
  });

  it('refuses a check-in without a check-out, and a check-out without a check-in', async () => {
    const app = await start();
    expect((await search(app, { city: 'Lisbon', checkIn: '2026-12-01' })).status).toBe(400);
    expect((await search(app, { city: 'Lisbon', checkOut: '2026-12-08' })).status).toBe(400);
  });

  it.each([
    ['the same day', '2026-12-01', '2026-12-01'],
    ['a check-out before the check-in', '2026-12-08', '2026-12-01'],
  ])('refuses a stay with %s', async (_, checkIn, checkOut) => {
    const app = await start();
    expect((await search(app, { city: 'Lisbon', checkIn, checkOut })).status).toBe(400);
  });

  it.each([
    ['not a date', 'tomorrow', '2026-12-08'],
    ['a short month', '2026-7-1', '2026-07-08'],
    ['a day that is not in the month', '2026-02-30', '2026-03-02'],
    ['an empty check-in', '', '2026-12-08'],
    ['a time, not a day', '2026-12-01T10:00', '2026-12-08'],
  ])('refuses %s with 400', async (_, checkIn, checkOut) => {
    const app = await start();
    expect((await search(app, { city: 'Lisbon', checkIn, checkOut })).status).toBe(400);
  });
});

describe('the city', () => {
  it.each<Record<string, string>>([{}, { city: '' }, { city: '   ' }])(
    'refuses a search with no city, %j',
    async query => {
      const app = await start();
      expect((await search(app, query)).status).toBe(400);
    },
  );

  it('refuses a city given twice', async () => {
    const app = await start();
    const response = await fetch(`${app.address}/${app.apiPrefix}/listings?city=Lisbon&city=Porto`);
    expect(response.status).toBe(400);
  });
});

describe('the order of the results', () => {
  it('gives the lowest nightly price first', async () => {
    const app = await start();
    const owner = await host(app);
    const dear = await published(app, owner, { ...DESCRIPTION, nightlyPrice: 15000 });
    const cheap = await published(app, owner, { ...DESCRIPTION, nightlyPrice: 9000 });
    const middle = await published(app, owner, { ...DESCRIPTION, nightlyPrice: 12000 });
    expect(await idsOf(await search(app, { city: 'Lisbon' }))).toEqual([cheap, middle, dear]);
  });

  it('gives the listing published first when prices are equal, whatever the order they were created in', async () => {
    const app = await start();
    const owner = await host(app);
    const first = await createListing(app, owner);
    const second = await createListing(app, owner);
    await step(app, owner, second, 'publish');
    await later();
    await step(app, owner, first, 'publish');
    expect(await idsOf(await search(app, { city: 'Lisbon' }))).toEqual([second, first]);
  });

  it('keeps the first time a listing was published when it is published again after a suspension', async () => {
    const app = await start();
    const owner = await host(app);
    const earlier = await published(app, owner);
    await later();
    const newer = await published(app, owner);
    await step(app, owner, earlier, 'suspend');
    await step(app, owner, earlier, 'publish');
    expect(await idsOf(await search(app, { city: 'Lisbon' }))).toEqual([earlier, newer]);
  });

  it('gives the lower id first when prices and publish times are equal', async () => {
    const app = await start();
    const owner = await host(app);
    const ids = [await published(app, owner), await published(app, owner), await published(app, owner)];

    const databasePath = join(directory, 'openstay.db');
    const database = openDatabase(databasePath);
    database.exec(`UPDATE listings SET published_at = '2026-01-01T00:00:00.000Z';`);
    database.close();

    expect(await idsOf(await search(app, { city: 'Lisbon' }))).toEqual([...ids].sort());
  });
});

describe('an existing database', () => {
  it('finds its published listings after the columns a search reads are added to it', async () => {
    const databasePath = join(directory, 'openstay.db');
    const id = '11111111-1111-1111-1111-111111111111';
    const old = new DatabaseSync(databasePath);
    old.exec(`
      CREATE TABLE listings (
        id TEXT PRIMARY KEY, host_id TEXT NOT NULL, title TEXT NOT NULL, city TEXT NOT NULL,
        capacity INTEGER NOT NULL, nightly_price INTEGER NOT NULL, cleaning_fee INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL
      );
    `);
    old
      .prepare(
        `INSERT INTO listings VALUES (?, 'host-id', 'Old loft', ' Lisbon ', 2, 12000, 0, 'flexible', 'published', '2026-01-01T00:00:00.000Z')`,
      )
      .run(id);
    old.close();

    const app = await start(databasePath);
    expect(await idsOf(await search(app, { city: 'LISBON' }))).toEqual([id]);
  });
});

/** Blocks or frees these nights of a listing as its host. */
async function nights(app: Application, owner: Account, id: string, change: 'block' | 'unblock', range: unknown) {
  const response = await send(app, 'POST', `/listings/${id}/${change}`, range, owner.token);
  expect(response.status).toBe(200);
}

/** Sets the stay limits of a listing as its host. */
async function stayLimits(app: Application, owner: Account, id: string, minNights: number, maxNights: number) {
  const response = await send(app, 'PUT', `/listings/${id}/stay-limits`, { minNights, maxNights }, owner.token);
  expect(response.status).toBe(200);
}

describe('a stay the listing does not take, or whose night it blocks', () => {
  it('leaves out a listing when a night of the stay is blocked', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await nights(app, owner, id, 'block', { from: '2026-12-04', to: '2026-12-05' });

    expect(await idsOf(await search(app, { city: 'Lisbon', ...WEEK }))).toEqual([]);
  });

  it('keeps a listing whose blocked night is only the check-out day, which is not a night of the stay', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await nights(app, owner, id, 'block', { from: '2026-12-08', to: '2026-12-09' });

    expect(await idsOf(await search(app, { city: 'Lisbon', ...WEEK }))).toEqual([id]);
  });

  it('finds the listing again once the blocked night is freed', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await nights(app, owner, id, 'block', { from: '2026-12-04', to: '2026-12-05' });
    await nights(app, owner, id, 'unblock', { from: '2026-12-04', to: '2026-12-05' });

    expect(await idsOf(await search(app, { city: 'Lisbon', ...WEEK }))).toEqual([id]);
  });

  it('leaves out a listing whose shortest stay is longer than the stay', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await stayLimits(app, owner, id, 8, 30);

    expect(await idsOf(await search(app, { city: 'Lisbon', ...WEEK }))).toEqual([]);
    expect(await idsOf(await search(app, { city: 'Lisbon', checkIn: '2026-12-01', checkOut: '2026-12-09' }))).toEqual([
      id,
    ]);
  });

  it('leaves out a listing whose longest stay is shorter than the stay', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await stayLimits(app, owner, id, 1, 6);

    expect(await idsOf(await search(app, { city: 'Lisbon', ...WEEK }))).toEqual([]);
    expect(await idsOf(await search(app, { city: 'Lisbon', checkIn: '2026-12-01', checkOut: '2026-12-07' }))).toEqual([
      id,
    ]);
  });

  it('finds a listing for a stay exactly as long as its limits, at both ends', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await stayLimits(app, owner, id, 7, 7);

    expect(await idsOf(await search(app, { city: 'Lisbon', ...WEEK }))).toEqual([id]);
  });

  it('ignores blocked nights and stay limits for a search without dates', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await nights(app, owner, id, 'block', { from: '2026-12-04', to: '2026-12-05' });
    await stayLimits(app, owner, id, 30, 60);

    expect(await idsOf(await search(app, { city: 'Lisbon' }))).toEqual([id]);
  });

  it('keeps a listing for a stay that clears its limits and blocks none of its nights, beside one that does not', async () => {
    const app = await start();
    const owner = await host(app);
    const blocked = await published(app, owner, { ...DESCRIPTION, nightlyPrice: 10000 });
    const short = await published(app, owner, { ...DESCRIPTION, nightlyPrice: 11000 });
    const open = await published(app, owner, { ...DESCRIPTION, nightlyPrice: 12000 });
    await nights(app, owner, blocked, 'block', { from: '2026-12-03', to: '2026-12-04' });
    await stayLimits(app, owner, short, 10, 20);

    expect(await idsOf(await search(app, { city: 'Lisbon', ...WEEK }))).toEqual([open]);
  });
});
