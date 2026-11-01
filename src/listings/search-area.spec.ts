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
  directory = mkdtempSync(join(tmpdir(), 'openstay-search-area-'));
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

/** The box of the query fields south, west, north and east, as text. */
const box = (south: string, west: string, north: string, east: string) => ({ south, west, north, east });

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application) => account(app, 'host@example.com', ['host']);

/**
 * A published listing as its host, placed at this location unless none is given. Each step is answered as its route
 * says, so a set-up that is refused fails the test here.
 */
async function published(
  app: Application,
  owner: Account,
  {
    city = 'Lisbon',
    location,
    nightlyPrice = DESCRIPTION.nightlyPrice,
  }: { city?: string; location?: { latitude: number; longitude: number }; nightlyPrice?: number } = {},
): Promise<string> {
  const created = await send(app, 'POST', '/listings', { ...DESCRIPTION, city, nightlyPrice }, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  if (location !== undefined) {
    expect((await send(app, 'PUT', `/listings/${id}/location`, location, owner.token)).status).toBe(200);
  }
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, HOUSE_RULES, owner.token)).status).toBe(200);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

async function idsOf(response: Response): Promise<string[]> {
  expect(response.status).toBe(200);
  return ((await response.json()) as { id: string }[]).map(listing => listing.id);
}

/** Lisbon, about 38.7 north and 9.1 west. */
const LISBON = { latitude: 38.7, longitude: -9.1 };
/** A box round Lisbon: the south-west and north-east corners are both inside it. */
const AROUND_LISBON = box('38', '-10', '39', '-9');

describe('a search by area', () => {
  it('finds the published listings placed inside the box, without a city', async () => {
    const app = await start();
    const owner = await host(app);
    const inside = await published(app, owner, { location: LISBON });
    await published(app, owner, { location: { latitude: 41.2, longitude: -8.6 } });

    expect(await idsOf(await search(app, AROUND_LISBON))).toEqual([inside]);
  });

  it('finds a listing on any edge of the box, the edges included', async () => {
    const app = await start();
    const owner = await host(app);
    const southEdge = await published(app, owner, { location: { latitude: 38, longitude: -9.5 } });
    const northEdge = await published(app, owner, { location: { latitude: 39, longitude: -9.5 } });
    const westEdge = await published(app, owner, { location: { latitude: 38.5, longitude: -10 } });
    const eastEdge = await published(app, owner, { location: { latitude: 38.5, longitude: -9 } });
    const corner = await published(app, owner, { location: { latitude: 39, longitude: -10 } });
    const outside = await published(app, owner, { location: { latitude: 38.5, longitude: -8.99 } });

    const found = await idsOf(await search(app, AROUND_LISBON));
    expect(found.sort()).toEqual([southEdge, northEdge, westEdge, eastEdge, corner].sort());
    expect(found).not.toContain(outside);
  });

  it('finds a listing placed exactly on a box of a single point, since the edges are included', async () => {
    const app = await start();
    const owner = await host(app);
    const point = await published(app, owner, { location: LISBON });
    expect(await idsOf(await search(app, box('38.7', '-9.1', '38.7', '-9.1')))).toEqual([point]);
  });

  it('never finds a listing with no location, whatever the box', async () => {
    const app = await start();
    const owner = await host(app);
    await published(app, owner);
    expect(await idsOf(await search(app, box('-90', '-180', '90', '180')))).toEqual([]);
  });

  it('leaves out a listing that is not published, even when it is placed inside the box', async () => {
    const app = await start();
    const owner = await host(app);
    const suspended = await published(app, owner, { location: LISBON });
    expect((await send(app, 'POST', `/listings/${suspended}/suspend`, undefined, owner.token)).status).toBe(200);
    expect(await idsOf(await search(app, AROUND_LISBON))).toEqual([]);
  });

  it('finds a listing across cities, when the box holds several', async () => {
    const app = await start();
    const owner = await host(app);
    const lisbon = await published(app, owner, { city: 'Lisbon', location: LISBON });
    const cascais = await published(app, owner, { city: 'Cascais', location: { latitude: 38.69, longitude: -9.42 } });
    expect((await idsOf(await search(app, AROUND_LISBON))).sort()).toEqual([lisbon, cascais].sort());
  });

  it('keeps the listings inside the box when a city is given too, and both must hold', async () => {
    const app = await start();
    const owner = await host(app);
    const lisbon = await published(app, owner, { city: 'Lisbon', location: LISBON });
    await published(app, owner, { city: 'Cascais', location: { latitude: 38.69, longitude: -9.42 } });

    expect(await idsOf(await search(app, { city: 'Lisbon', ...AROUND_LISBON }))).toEqual([lisbon]);
    expect(await idsOf(await search(app, { city: 'Porto', ...AROUND_LISBON }))).toEqual([]);
  });

  it('gives the listings inside the box in the order of the search, and the filters still apply', async () => {
    const app = await start();
    const owner = await host(app);
    const dear = await published(app, owner, { nightlyPrice: 15000, location: { latitude: 38.5, longitude: -9.5 } });
    const cheap = await published(app, owner, { nightlyPrice: 9000, location: { latitude: 38.6, longitude: -9.6 } });
    const middle = await published(app, owner, { nightlyPrice: 12000, location: { latitude: 38.4, longitude: -9.4 } });
    await published(app, owner, { nightlyPrice: 8000, location: { latitude: 41.2, longitude: -8.6 } });

    expect(await idsOf(await search(app, AROUND_LISBON))).toEqual([cheap, middle, dear]);
    expect(await idsOf(await search(app, { ...AROUND_LISBON, maxPrice: '12000' }))).toEqual([cheap, middle]);
  });

  it('answers the same as before when no area is given', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner, { location: LISBON });
    expect(await idsOf(await search(app, { city: 'Lisbon' }))).toEqual([id]);
  });

  it('reads the degrees whether they are whole or have decimals, and the box is as wide as its edges', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner, { location: LISBON });
    expect(await idsOf(await search(app, box('38', '-10', '39', '-9')))).toEqual([id]);
    expect(await idsOf(await search(app, box('38.0', '-10.00', '39.00', '-9.0')))).toEqual([id]);
    expect(await idsOf(await search(app, box('38.7', '-9.1', '38.8', '-9.0')))).toEqual([id]);
  });

  it('accepts a box whose south equals its north, and whose west equals its east', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner, { location: LISBON });
    // A box whose south is its north is a line of latitude; one whose west is its east is a line of longitude.
    expect(await idsOf(await search(app, box('38.7', '-10', '38.7', '-9')))).toEqual([id]);
    expect(await idsOf(await search(app, box('38', '-9.1', '39', '-9.1')))).toEqual([id]);
    expect(await idsOf(await search(app, box('38.8', '-10', '38.8', '-9')))).toEqual([]);
  });
});

describe('a search by area that makes no sense', () => {
  it.each([
    ['only a south', { south: '38' }],
    ['a south, a west and a north, but no east', { south: '38', west: '-10', north: '39' }],
    ['a south and an east only', { south: '38', east: '-9' }],
  ])('refuses %s with 400', async (_, query) => {
    const app = await start();
    expect((await search(app, { city: 'Lisbon', ...query })).status).toBe(400);
    expect((await search(app, query)).status).toBe(400);
  });

  it.each([
    ['a south above the north', box('39', '-10', '38', '-9')],
    ['a west east of the east', box('38', '-9', '39', '-10')],
  ])('refuses %s with 400', async (_, query) => {
    const app = await start();
    expect((await search(app, query)).status).toBe(400);
  });

  it.each([
    ['a south below -90', box('-91', '-10', '39', '-9')],
    ['a north above 90', box('38', '-10', '90.5', '-9')],
    ['a west below -180', box('38', '-181', '39', '-9')],
    ['an east above 180', box('38', '-10', '39', '180.5')],
  ])('refuses %s with 400', async (_, query) => {
    const app = await start();
    expect((await search(app, query)).status).toBe(400);
  });

  it.each([
    ['a south that is not a number', box('thirty-eight', '-10', '39', '-9')],
    ['a west that is empty', box('38', '', '39', '-9')],
    ['a north that is not a number at all', box('38', '-10', 'NaN', '-9')],
    ['a south with a comma', box('38,5', '-10', '39', '-9')],
  ])('refuses %s with 400', async (_, query) => {
    const app = await start();
    expect((await search(app, query)).status).toBe(400);
  });

  it('refuses an area given twice, with 400', async () => {
    const app = await start();
    const response = await fetch(
      `${app.address}/${app.apiPrefix}/listings?south=38&south=39&west=-10&north=39&east=-9`,
    );
    expect(response.status).toBe(400);
  });

  it('refuses a search with neither a city nor an area, with 400', async () => {
    const app = await start();
    expect((await search(app, {})).status).toBe(400);
  });

  it('refuses a blank city given beside an area, with 400', async () => {
    const app = await start();
    expect((await search(app, { city: '  ', ...AROUND_LISBON })).status).toBe(400);
  });
});
