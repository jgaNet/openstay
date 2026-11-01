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

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-amenities-'));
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
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

async function listingOf(app: Application, owner: Account): Promise<string> {
  const response = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

function declare(app: Application, id: string, body: unknown, token?: string) {
  return send(app, 'PUT', `/listings/${id}/amenities`, body, token);
}

async function amenitiesOf(app: Application, id: string, token?: string): Promise<string[]> {
  const listing = (await (await send(app, 'GET', `/listings/${id}`, undefined, token)).json()) as {
    amenities: string[];
  };
  return listing.amenities;
}

describe('the amenities of a listing', () => {
  it('are none until the host declares them', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    expect(await amenitiesOf(app, id, owner.token)).toEqual([]);
  });

  it('are declared by the host and read on the listing, in the order of the list whatever the order declared', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);

    const response = await declare(app, id, { amenities: ['workspace', 'wifi', 'air-conditioning'] }, owner.token);
    expect(response.status).toBe(200);
    expect(((await response.json()) as { amenities: string[] }).amenities).toEqual([
      'wifi',
      'air-conditioning',
      'workspace',
    ]);
    expect(await amenitiesOf(app, id, owner.token)).toEqual(['wifi', 'air-conditioning', 'workspace']);
  });

  it('are visible to anyone who sees the listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token);
    await declare(app, id, { amenities: ['pool'] }, owner.token);

    expect(await amenitiesOf(app, id)).toEqual(['pool']);
  });

  it('replace the whole set: an amenity declared earlier and not again is gone', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { amenities: ['wifi', 'pool', 'heating'] }, owner.token);

    expect((await declare(app, id, { amenities: ['kitchen'] }, owner.token)).status).toBe(200);
    expect(await amenitiesOf(app, id, owner.token)).toEqual(['kitchen']);
  });

  it('can be declared as an empty set, which declares none', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { amenities: ['wifi'] }, owner.token);

    expect((await declare(app, id, { amenities: [] }, owner.token)).status).toBe(200);
    expect(await amenitiesOf(app, id, owner.token)).toEqual([]);
  });

  it('accept every amenity on the list, once each', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    const all = ['wifi', 'kitchen', 'parking', 'washer', 'air-conditioning', 'heating', 'pool', 'workspace'];

    expect((await declare(app, id, { amenities: [...all].reverse() }, owner.token)).status).toBe(200);
    expect(await amenitiesOf(app, id, owner.token)).toEqual(all);
  });

  it.each([
    ['an amenity outside the list', ['wifi', 'jacuzzi']],
    ['an amenity in another case', ['WiFi']],
    ['an empty name', ['']],
    ['an amenity named twice', ['wifi', 'pool', 'wifi']],
  ])('refuses %s, and keeps the set it had', async (_, amenities) => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { amenities: ['kitchen'] }, owner.token);

    expect((await declare(app, id, { amenities }, owner.token)).status).toBe(422);
    expect(await amenitiesOf(app, id, owner.token)).toEqual(['kitchen']);
  });

  it('refuses a body that is not a list of names, or that is missing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    expect((await declare(app, id, { amenities: 'wifi' }, owner.token)).status).toBe(400);
    expect((await declare(app, id, { amenities: [1] }, owner.token)).status).toBe(400);
    expect((await declare(app, id, { amenities: [null] }, owner.token)).status).toBe(400);
    expect((await declare(app, id, {}, owner.token)).status).toBe(400);
  });

  it('is refused for a traveller, or for a host who does not own the listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    // Published, so that the others can see the listing and are refused for not being its host.
    expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);

    expect((await declare(app, id, { amenities: ['wifi'] }, guest.token)).status).toBe(403);
    expect((await declare(app, id, { amenities: ['wifi'] }, other.token)).status).toBe(403);
    expect((await declare(app, id, { amenities: ['wifi'] })).status).toBe(401);
    expect(await amenitiesOf(app, id)).toEqual([]);
  });

  it('is refused for an archived listing, which stays as it was', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { amenities: ['parking'] }, owner.token);
    await send(app, 'POST', `/listings/${id}/archive`, undefined, owner.token);

    expect((await declare(app, id, { amenities: ['pool'] }, owner.token)).status).toBe(409);
    expect(await amenitiesOf(app, id, owner.token)).toEqual(['parking']);
  });

  it('answers 404 for a listing that does not exist', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    expect((await declare(app, 'no-such-listing', { amenities: ['wifi'] }, owner.token)).status).toBe(404);
  });
});
