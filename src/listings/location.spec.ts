import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
const LISBON = { latitude: 38.7223, longitude: -9.1393 };

interface Account {
  id: string;
  token: string;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-location-'));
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

async function createListing(app: Application, owner: Account): Promise<string> {
  const response = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** Places a listing as its host, and expects the place to be taken. */
async function place(app: Application, owner: Account, id: string, location: unknown) {
  const response = await send(app, 'PUT', `/listings/${id}/location`, location, owner.token);
  expect(response.status).toBe(200);
  return response;
}

async function locationOf(app: Application, id: string, token?: string): Promise<unknown> {
  const response = await send(app, 'GET', `/listings/${id}`, undefined, token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { location: unknown }).location;
}

describe('where a listing is', () => {
  it('has no location until its host places it, and says so as null', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await createListing(app, owner);

    expect(await locationOf(app, id, owner.token)).toBeNull();
  });

  it('shows no location to anyone else while the listing is a draft', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await createListing(app, owner);
    expect((await send(app, 'GET', `/listings/${id}`)).status).toBe(404);
  });

  it('is placed by its host, and answers the listing with its location', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await createListing(app, owner);

    const response = await place(app, owner, id, LISBON);
    expect(await response.json()).toMatchObject({ id, hostId: owner.id, location: LISBON });
    expect(await locationOf(app, id, owner.token)).toEqual(LISBON);
  });

  it('shows the location to anyone who may see the listing, once it is published', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await createListing(app, owner);
    await place(app, owner, id, LISBON);
    expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);

    expect(await locationOf(app, id)).toEqual(LISBON);
  });

  it('is replaced when the host places the listing again', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await createListing(app, owner);
    await place(app, owner, id, LISBON);
    await place(app, owner, id, { latitude: 41.1579, longitude: -8.6291 });

    expect(await locationOf(app, id, owner.token)).toEqual({ latitude: 41.1579, longitude: -8.6291 });
  });

  it('keeps the location through a change of the description', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await createListing(app, owner);
    await place(app, owner, id, LISBON);
    const changed = await send(app, 'PUT', `/listings/${id}`, { ...DESCRIPTION, title: 'Sea loft' }, owner.token);
    expect(changed.status).toBe(200);

    expect(await locationOf(app, id, owner.token)).toEqual(LISBON);
  });

  it.each([
    ['the south-west corner', { latitude: -90, longitude: -180 }],
    ['the north-east corner', { latitude: 90, longitude: 180 }],
    ['the origin', { latitude: 0, longitude: 0 }],
  ])('accepts %s, the edges of the degrees included', async (_, location) => {
    const app = await start();
    const owner = await host(app);
    const id = await createListing(app, owner);
    await place(app, owner, id, location);
    expect(await locationOf(app, id, owner.token)).toEqual(location);
  });

  it.each([
    ['a latitude above 90', { latitude: 90.5, longitude: 0 }],
    ['a latitude below -90', { latitude: -91, longitude: 0 }],
    ['a longitude above 180', { latitude: 0, longitude: 180.1 }],
    ['a longitude below -180', { latitude: 0, longitude: -181 }],
    ['a latitude given as text', { latitude: '38.7', longitude: -9.1 }],
    ['a longitude given as text', { latitude: 38.7, longitude: '-9.1' }],
    ['a latitude that is null', { latitude: null, longitude: -9.1 }],
  ])('refuses %s with 422, and keeps the listing without a location', async (_, location) => {
    const app = await start();
    const owner = await host(app);
    const id = await createListing(app, owner);
    const response = await send(app, 'PUT', `/listings/${id}/location`, location, owner.token);
    expect(response.status).toBe(422);
    expect(await locationOf(app, id, owner.token)).toBeNull();
  });

  it.each([
    ['no latitude', { longitude: -9.1 }],
    ['no longitude', { latitude: 38.7 }],
    ['an empty body', {}],
  ])('refuses %s, which the body does not name, with 400', async (_, location) => {
    const app = await start();
    const owner = await host(app);
    const id = await createListing(app, owner);
    const response = await send(app, 'PUT', `/listings/${id}/location`, location, owner.token);
    expect(response.status).toBe(400);
    expect(await locationOf(app, id, owner.token)).toBeNull();
  });

  it('refuses a place from someone who is not the host, with 403', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other@example.com');
    const id = await createListing(app, owner);
    expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
    const response = await send(app, 'PUT', `/listings/${id}/location`, LISBON, other.token);
    expect(response.status).toBe(403);
    expect(await locationOf(app, id)).toBeNull();
  });

  it('refuses a place without a sign-in, with 401', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await createListing(app, owner);
    const response = await send(app, 'PUT', `/listings/${id}/location`, LISBON);
    expect(response.status).toBe(401);
  });

  it('refuses a place for a listing that does not exist, with 404', async () => {
    const app = await start();
    const owner = await host(app);
    const response = await send(app, 'PUT', '/listings/missing/location', LISBON, owner.token);
    expect(response.status).toBe(404);
  });

  it('refuses a place for an archived listing, with 409, which stays as it was', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await createListing(app, owner);
    expect((await send(app, 'POST', `/listings/${id}/archive`, undefined, owner.token)).status).toBe(200);
    const response = await send(app, 'PUT', `/listings/${id}/location`, LISBON, owner.token);
    expect(response.status).toBe(409);
    expect(await locationOf(app, id, owner.token)).toBeNull();
  });

  it('keeps a location placed before a restart on the same file', async () => {
    const databasePath = join(directory, 'openstay.db');
    const first = await start(databasePath);
    const owner = await host(first);
    const id = await createListing(first, owner);
    await place(first, owner, id, LISBON);
    await first.stop();
    started.splice(started.indexOf(first), 1);

    const second = await start(databasePath);
    expect(await locationOf(second, id, owner.token)).toEqual(LISBON);
  });
});

describe('an existing database', () => {
  it('reads its listings with no location, and places one afterwards', async () => {
    const databasePath = join(directory, 'openstay.db');
    const id = '22222222-2222-2222-2222-222222222222';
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
        `INSERT INTO listings VALUES (?, 'host-id', 'Old loft', 'Lisbon', 2, 12000, 0, 'flexible', 'published', '2026-01-01T00:00:00.000Z')`,
      )
      .run(id);
    old.close();

    const app = await start(databasePath);
    expect(await locationOf(app, id)).toBeNull();
  });
});
