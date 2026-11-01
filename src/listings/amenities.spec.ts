import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
  body: any;
}

interface Signed {
  id: string;
  token: string;
}

const PASSWORD = 'correct horse';
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

describe('the amenities', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;

  async function start(databasePath: string): Promise<Application> {
    const started = await createApplication({ databasePath });
    await started.start(0);
    return started;
  }

  async function send(method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app.address}/${app.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  const create = (signed: Signed = host) => send('POST', '/listings', description, signed.token);
  const declare = (id: string, body: unknown, signed: Signed = host) =>
    send('PUT', `/listings/${id}/amenities`, body, signed.token);
  const read = async (id: string) => (await send('GET', `/listings/${id}`, undefined, host.token)).body.amenities;

  async function listingIn(status: 'draft' | 'published' | 'archived', signed: Signed = host): Promise<string> {
    const id = (await create(signed)).body.id;
    if (status === 'published') await send('POST', `/listings/${id}/publish`, undefined, signed.token);
    if (status === 'archived') await send('POST', `/listings/${id}/archive`, undefined, signed.token);
    return id;
  }

  beforeEach(async () => {
    app = await start(':memory:');
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  it('is none until the host declares any, and a listing shows an empty list', async () => {
    const id = (await create()).body.id;
    expect(await read(id)).toEqual([]);
  });

  it('is declared as a whole set, and the listing answers with it in the order of the list', async () => {
    const id = (await create()).body.id;
    const reply = await declare(id, { amenities: ['workspace', 'wifi', 'air-conditioning'] });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ id, ...description, status: 'draft' });
    expect(reply.body.amenities).toEqual(['wifi', 'air-conditioning', 'workspace']);
    expect(await read(id)).toEqual(['wifi', 'air-conditioning', 'workspace']);
  });

  it('replaces the set declared before, and an empty list declares none', async () => {
    const id = (await create()).body.id;
    await declare(id, { amenities: ['wifi', 'pool'] });
    await declare(id, { amenities: ['kitchen'] });
    expect(await read(id)).toEqual(['kitchen']);
    await declare(id, { amenities: [] });
    expect(await read(id)).toEqual([]);
  });

  it('accepts every amenity of the list', async () => {
    const id = (await create()).body.id;
    const all = ['wifi', 'kitchen', 'parking', 'washer', 'air-conditioning', 'heating', 'pool', 'workspace'];
    expect((await declare(id, { amenities: [...all].reverse() })).status).toBe(200);
    expect(await read(id)).toEqual(all);
  });

  it('refuses an amenity outside the list with 422, and leaves the set as it was', async () => {
    const id = (await create()).body.id;
    await declare(id, { amenities: ['wifi'] });
    expect((await declare(id, { amenities: ['wifi', 'sauna'] })).status).toBe(422);
    expect((await declare(id, { amenities: ['Wifi'] })).status).toBe(422);
    expect(await read(id)).toEqual(['wifi']);
  });

  it('refuses an amenity named twice with 422', async () => {
    const id = (await create()).body.id;
    expect((await declare(id, { amenities: ['wifi', 'wifi'] })).status).toBe(422);
    expect(await read(id)).toEqual([]);
  });

  it('refuses a body or a list of the wrong JSON type with 400', async () => {
    const id = (await create()).body.id;
    expect((await declare(id, {})).status).toBe(400);
    expect((await declare(id, { amenities: 'wifi' })).status).toBe(400);
    expect((await declare(id, { amenities: [1] })).status).toBe(400);
    expect((await declare(id, ['wifi'])).status).toBe(400);
    expect(await read(id)).toEqual([]);
  });

  it('is changed only by the host of the listing, signed in', async () => {
    const published = await listingIn('published');
    expect((await send('PUT', `/listings/${published}/amenities`, { amenities: ['pool'] })).status).toBe(401);
    expect((await declare(published, { amenities: ['pool'] }, otherHost)).status).toBe(403);
    expect((await declare(published, { amenities: ['pool'] }, traveller)).status).toBe(403);
    expect((await declare('no-such-listing', { amenities: ['pool'] })).status).toBe(404);
  });

  it('is not changed on a draft by someone other than its host, who sees no such listing', async () => {
    const draft = await listingIn('draft');
    expect((await declare(draft, { amenities: ['pool'] }, otherHost)).status).toBe(404);
  });

  it('is refused on an archived listing with 409', async () => {
    const archived = await listingIn('archived');
    expect((await declare(archived, { amenities: ['pool'] })).status).toBe(409);
    expect(await read(archived)).toEqual([]);
  });

  it('does not change the description, the status or the tourist tax', async () => {
    const id = await listingIn('published');
    await send('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 200 }, host.token);
    await declare(id, { amenities: ['heating'] });
    expect((await send('GET', `/listings/${id}`, undefined, host.token)).body).toMatchObject({
      ...description,
      status: 'published',
      touristTax: 200,
      amenities: ['heating'],
    });
  });

  it('is kept across a restart on the same file', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'openstay-amenities-'));
    const databasePath = join(directory, 'openstay.db');
    try {
      await app.stop();
      app = await start(databasePath);
      host = await signIn('host@example.com', ['host']);
      const id = (await create()).body.id;
      await declare(id, { amenities: ['parking', 'washer'] });
      await app.stop();

      app = await start(databasePath);
      expect(await read(id)).toEqual(['parking', 'washer']);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('is none for a listing made before amenities were kept', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'openstay-amenities-'));
    const databasePath = join(directory, 'openstay.db');
    try {
      await app.stop();
      app = await start(databasePath);
      host = await signIn('host@example.com', ['host']);
      const id = (await create()).body.id;
      await app.stop();

      // Takes the column away again, as a database from before it existed has it.
      const db = new DatabaseSync(databasePath);
      db.exec('ALTER TABLE listings DROP COLUMN amenities;');
      db.close();

      app = await start(databasePath);
      expect(await read(id)).toEqual([]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
