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
const HOUSE_RULES = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };

interface Account {
  id: string;
  token: string;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-search-filters-'));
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
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Searches with these query fields, given as text; a field left out is not sent. */
function search(app: Application, query: Record<string, string> = {}): Promise<Response> {
  const text = new URLSearchParams(query).toString();
  return send(app, 'GET', `/listings${text ? `?${text}` : ''}`);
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

/**
 * A published listing as its host: priced, with the amenities and whether pets are allowed. Each step is
 * answered as its route says, so a set-up that is refused fails the test here.
 */
async function published(
  app: Application,
  owner: Account,
  {
    nightlyPrice,
    amenities,
    pets = false,
    city = 'Lisbon',
  }: { nightlyPrice: number; amenities: string[]; pets?: boolean; city?: string },
): Promise<string> {
  const created = await send(app, 'POST', '/listings', { ...DESCRIPTION, city, nightlyPrice }, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'PUT', `/listings/${id}/amenities`, { amenities }, owner.token)).status).toBe(200);
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, { ...HOUSE_RULES, pets }, owner.token)).status).toBe(
    200,
  );
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

async function idsOf(response: Response): Promise<string[]> {
  expect(response.status).toBe(200);
  return ((await response.json()) as { id: string }[]).map(listing => listing.id);
}

/**
 * Three listings in Lisbon, in the order a search gives them (cheapest first):
 * `cheap` at 9000 with wifi and a pool, allowing pets; `middle` at 12000 with wifi only, not allowing pets;
 * `dear` at 15000 with wifi and a kitchen, allowing pets.
 */
async function threeListings(app: Application) {
  const owner = await account(app, 'host@example.com', ['host']);
  const cheap = await published(app, owner, { nightlyPrice: 9000, amenities: ['wifi', 'pool'], pets: true });
  const middle = await published(app, owner, { nightlyPrice: 12000, amenities: ['wifi'] });
  const dear = await published(app, owner, { nightlyPrice: 15000, amenities: ['kitchen', 'wifi'], pets: true });
  return { owner, cheap, middle, dear };
}

describe('the highest nightly price', () => {
  it('keeps the listings at or below it, the price itself included, in the order of the search', async () => {
    const app = await start();
    const { cheap, middle } = await threeListings(app);

    expect(await idsOf(await search(app, { city: 'Lisbon', maxPrice: '12000' }))).toEqual([cheap, middle]);
    expect(await idsOf(await search(app, { city: 'Lisbon', maxPrice: '9000' }))).toEqual([cheap]);
  });

  it('keeps every listing when it is above all of them, and none when it is below all of them', async () => {
    const app = await start();
    const { cheap, middle, dear } = await threeListings(app);

    expect(await idsOf(await search(app, { city: 'Lisbon', maxPrice: '20000' }))).toEqual([cheap, middle, dear]);
    expect(await idsOf(await search(app, { city: 'Lisbon', maxPrice: '8999' }))).toEqual([]);
  });

  it('finds nothing for a highest price of 0, which is a price, not a mistake', async () => {
    const app = await start();
    await threeListings(app);
    expect(await idsOf(await search(app, { city: 'Lisbon', maxPrice: '0' }))).toEqual([]);
  });

  it.each(['-1', '', '12.5', 'cheap', '1e4', ' 12000'])('refuses a highest price of %j with 400', async maxPrice => {
    const app = await start();
    await threeListings(app);
    expect((await search(app, { city: 'Lisbon', maxPrice })).status).toBe(400);
  });

  it('refuses a highest price given twice', async () => {
    const app = await start();
    const response = await fetch(`${app.address}/v1/listings?city=Lisbon&maxPrice=9000&maxPrice=12000`);
    expect(response.status).toBe(400);
  });
});

describe('the amenities', () => {
  it('keeps only the listings that have every amenity named', async () => {
    const app = await start();
    const { cheap, dear } = await threeListings(app);

    expect(await idsOf(await search(app, { city: 'Lisbon', amenities: 'wifi,pool' }))).toEqual([cheap]);
    expect(await idsOf(await search(app, { city: 'Lisbon', amenities: 'wifi,kitchen' }))).toEqual([dear]);
  });

  it('keeps every listing that has an amenity named alone, in the order of the search', async () => {
    const app = await start();
    const { cheap, middle, dear } = await threeListings(app);

    expect(await idsOf(await search(app, { city: 'Lisbon', amenities: 'wifi' }))).toEqual([cheap, middle, dear]);
  });

  it('finds nothing when no listing has every amenity named', async () => {
    const app = await start();
    await threeListings(app);
    expect(await idsOf(await search(app, { city: 'Lisbon', amenities: 'pool,kitchen' }))).toEqual([]);
    expect(await idsOf(await search(app, { city: 'Lisbon', amenities: 'workspace' }))).toEqual([]);
  });

  it('reads the names separated by commas, with spaces around them and a name given twice as once', async () => {
    const app = await start();
    const { cheap } = await threeListings(app);

    expect(await idsOf(await search(app, { city: 'Lisbon', amenities: 'wifi, pool' }))).toEqual([cheap]);
    expect(await idsOf(await search(app, { city: 'Lisbon', amenities: 'pool,wifi,pool' }))).toEqual([cheap]);
  });

  it('leaves out a listing with no amenities at all when any amenity is named', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const bare = await published(app, owner, { nightlyPrice: 9000, amenities: [] });
    const wired = await published(app, owner, { nightlyPrice: 9000, amenities: ['wifi'] });

    expect(await idsOf(await search(app, { city: 'Lisbon' }))).toEqual([bare, wired]);
    expect(await idsOf(await search(app, { city: 'Lisbon', amenities: 'wifi' }))).toEqual([wired]);
  });

  it.each([
    ['an amenity outside the list', 'wifi,jacuzzi'],
    ['an amenity in another case', 'WiFi'],
    ['an empty name after a comma', 'wifi,'],
    ['an empty name before a comma', ',wifi'],
    ['an empty name between two commas', 'wifi,,pool'],
    ['an amenity given as nothing', ''],
  ])('refuses %s with 400', async (_, amenities) => {
    const app = await start();
    await threeListings(app);
    expect((await search(app, { city: 'Lisbon', amenities })).status).toBe(400);
  });

  it('refuses amenities given twice', async () => {
    const app = await start();
    const response = await fetch(`${app.address}/v1/listings?city=Lisbon&amenities=wifi&amenities=pool`);
    expect(response.status).toBe(400);
  });
});

describe('the pets', () => {
  it('keeps only the listings that allow pets when pets is true', async () => {
    const app = await start();
    const { cheap, dear } = await threeListings(app);
    expect(await idsOf(await search(app, { city: 'Lisbon', pets: 'true' }))).toEqual([cheap, dear]);
  });

  it.each<Record<string, string>>([{}, { pets: 'false' }])(
    'filters nothing when pets is absent or false, %j',
    async extra => {
      const app = await start();
      const { cheap, middle, dear } = await threeListings(app);
      expect(await idsOf(await search(app, { city: 'Lisbon', ...extra }))).toEqual([cheap, middle, dear]);
    },
  );

  it.each(['yes', 'TRUE', '1', 'no', ''])('refuses pets given as %j with 400', async pets => {
    const app = await start();
    await threeListings(app);
    expect((await search(app, { city: 'Lisbon', pets })).status).toBe(400);
  });

  it('follows the house rules as they stand: a listing that stops allowing pets is left out', async () => {
    const app = await start();
    const { owner, cheap, dear } = await threeListings(app);
    expect(
      (await send(app, 'PUT', `/listings/${cheap}/house-rules`, { ...HOUSE_RULES, pets: false }, owner.token)).status,
    ).toBe(200);

    expect(await idsOf(await search(app, { city: 'Lisbon', pets: 'true' }))).toEqual([dear]);
  });
});

describe('the filters together, with the other parts of a search', () => {
  it('keeps the listings that pass every filter, in the order of the search', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const first = await published(app, owner, { nightlyPrice: 9000, amenities: ['wifi', 'kitchen'], pets: true });
    // Each of these fails one filter: the pets, the amenity, or the price.
    await published(app, owner, { nightlyPrice: 9500, amenities: ['wifi', 'kitchen'], pets: false });
    await published(app, owner, { nightlyPrice: 9500, amenities: ['wifi'], pets: true });
    await published(app, owner, { nightlyPrice: 30000, amenities: ['kitchen', 'wifi'], pets: true });
    const second = await published(app, owner, { nightlyPrice: 10000, amenities: ['kitchen', 'wifi'], pets: true });

    expect(
      await idsOf(await search(app, { city: 'Lisbon', maxPrice: '10000', amenities: 'wifi,kitchen', pets: 'true' })),
    ).toEqual([first, second]);
  });

  it('keeps the city the search names, whatever the filters', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const lisbon = await published(app, owner, { nightlyPrice: 9000, amenities: ['wifi'], pets: true });
    const porto = await published(app, owner, { nightlyPrice: 9000, amenities: ['wifi'], pets: true, city: 'Porto' });

    const filters = { maxPrice: '9000', amenities: 'wifi', pets: 'true' };
    expect(await idsOf(await search(app, { city: 'Porto', ...filters }))).toEqual([porto]);
    expect(await idsOf(await search(app, { city: 'Lisbon', ...filters }))).toEqual([lisbon]);
  });

  it('leaves out a listing the stay does not take, even when the filters all pass', async () => {
    const app = await start();
    const { owner, cheap, dear } = await threeListings(app);
    const blocked = await send(
      app,
      'POST',
      `/listings/${cheap}/block`,
      { from: '2026-12-04', to: '2026-12-05' },
      owner.token,
    );
    expect(blocked.status).toBe(200);

    const dates = { checkIn: '2026-12-01', checkOut: '2026-12-08' };
    expect(await idsOf(await search(app, { city: 'Lisbon', ...dates, amenities: 'wifi', pets: 'true' }))).toEqual([
      dear,
    ]);
  });

  it('keeps a filtered search a part of the unfiltered one, in the same order', async () => {
    const app = await start();
    await threeListings(app);

    const all = await idsOf(await search(app, { city: 'Lisbon' }));
    const filtered = await idsOf(
      await search(app, { city: 'Lisbon', maxPrice: '15000', amenities: 'wifi', pets: 'true' }),
    );
    expect(filtered.every(id => all.includes(id))).toBe(true);
    expect(filtered).toEqual(all.filter(id => filtered.includes(id)));
  });

  it('answers the same listings the filters name, with their fields as a search gives them', async () => {
    const app = await start();
    const { cheap } = await threeListings(app);
    const response = await search(app, { city: 'Lisbon', maxPrice: '9000', amenities: 'pool', pets: 'true' });
    const [listing] = (await response.json()) as { id: string; nightlyPrice: number; amenities: string[] }[];
    expect(listing).toMatchObject({ id: cheap, nightlyPrice: 9000, amenities: ['wifi', 'pool'] });
  });
});
