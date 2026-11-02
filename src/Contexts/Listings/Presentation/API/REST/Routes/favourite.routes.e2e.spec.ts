import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * The favourites over HTTP, as a traveller speaks them: the application boots on a free port over a database file of
 * its own, with a host whose listings are saved, and two travellers whose lists must not mix.
 */
describe('the favourites API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'favourites-e2e-secret';
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const app = await createApplication({ logger });
    await app.start(0);
    apps.push(app);
    return `${app.address}/${app.apiPrefix}`;
  };

  const call = async (api: string, method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  };

  const tokenOf = async (api: string, email: string, roles: string[] = ['traveller']) => {
    await call(api, 'POST', '/accounts', { email, password: 'a long password', roles });
    const signedIn = await call(api, 'POST', '/accounts/login', { email, password: 'a long password' });
    return signedIn.body.token as string;
  };

  /** A listing drafted by the host, and published unless `publishIt` is false. */
  const listing = async (
    api: string,
    host: string,
    fields: Partial<Record<string, unknown>> = {},
    publishIt = true,
  ) => {
    const drafted = await call(
      api,
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 4,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'moderate',
        ...fields,
      },
      host,
    );
    expect(drafted.status).toBe(201);
    if (publishIt) {
      expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, host)).status).toBe(204);
    }
    return drafted.body.id as string;
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-favourites-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('saves a published listing once, removes it, and changes nothing when asked again', async () => {
    const api = await boot();
    const host = await tokenOf(api, 'host@example.com', ['host']);
    const traveller = await tokenOf(api, 'traveller@example.com');
    const id = await listing(api, host);

    expect((await call(api, 'POST', `/listings/${id}/favourite`, undefined, traveller)).status).toBe(204);
    expect((await call(api, 'POST', `/listings/${id}/favourite`, undefined, traveller)).status).toBe(204);

    const saved = await call(api, 'GET', '/favourites', undefined, traveller);
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual([{ id, title: 'A place', city: 'Lisbon', nightlyPrice: 10000, status: 'published' }]);

    expect((await call(api, 'POST', `/listings/${id}/unfavourite`, undefined, traveller)).status).toBe(204);
    expect((await call(api, 'POST', `/listings/${id}/unfavourite`, undefined, traveller)).status).toBe(204);
    expect((await call(api, 'GET', '/favourites', undefined, traveller)).body).toEqual([]);
  });

  it('lists the most recently saved first', async () => {
    const api = await boot();
    const host = await tokenOf(api, 'host@example.com', ['host']);
    const traveller = await tokenOf(api, 'traveller@example.com');
    const first = await listing(api, host, { title: 'First' });
    const second = await listing(api, host, { title: 'Second' });
    const third = await listing(api, host, { title: 'Third' });

    await call(api, 'POST', `/listings/${first}/favourite`, undefined, traveller);
    await call(api, 'POST', `/listings/${third}/favourite`, undefined, traveller);
    await call(api, 'POST', `/listings/${second}/favourite`, undefined, traveller);
    // Saving the first again changes nothing: it keeps its place.
    await call(api, 'POST', `/listings/${first}/favourite`, undefined, traveller);

    const titles = (await call(api, 'GET', '/favourites', undefined, traveller)).body.map(
      (each: { title: string }) => each.title,
    );
    expect(titles).toEqual(['Second', 'Third', 'First']);
  });

  it('refuses to save a listing that is not published, whoever asks, and a listing that does not exist', async () => {
    const api = await boot();
    const host = await tokenOf(api, 'host@example.com', ['host']);
    const other = await tokenOf(api, 'other@example.com', ['host']);
    const traveller = await tokenOf(api, 'traveller@example.com');
    const draft = await listing(api, host, {}, false);
    const suspended = await listing(api, host);
    await call(api, 'POST', `/listings/${suspended}/suspend`, undefined, host);

    // A draft or a suspended listing is seen only by its host: the host is refused for its state, anyone else finds nothing.
    expect((await call(api, 'POST', `/listings/${draft}/favourite`, undefined, host)).status).toBe(409);
    expect((await call(api, 'POST', `/listings/${draft}/favourite`, undefined, traveller)).status).toBe(404);
    expect((await call(api, 'POST', `/listings/${draft}/favourite`, undefined, other)).status).toBe(404);
    expect((await call(api, 'POST', `/listings/${suspended}/favourite`, undefined, host)).status).toBe(409);
    expect((await call(api, 'POST', `/listings/${suspended}/favourite`, undefined, traveller)).status).toBe(404);
    expect((await call(api, 'POST', '/listings/no-such-listing/favourite', undefined, traveller)).status).toBe(404);

    expect((await call(api, 'GET', '/favourites', undefined, traveller)).body).toEqual([]);
  });

  it('keeps a listing suspended or archived since it was saved in the list, with its state', async () => {
    const api = await boot();
    const host = await tokenOf(api, 'host@example.com', ['host']);
    const traveller = await tokenOf(api, 'traveller@example.com');
    const suspended = await listing(api, host, { title: 'Suspended later' });
    const archived = await listing(api, host, { title: 'Archived later' });
    await call(api, 'POST', `/listings/${suspended}/favourite`, undefined, traveller);
    await call(api, 'POST', `/listings/${archived}/favourite`, undefined, traveller);

    await call(api, 'POST', `/listings/${suspended}/suspend`, undefined, host);
    await call(api, 'POST', `/listings/${archived}/archive`, undefined, host);

    const saved = (await call(api, 'GET', '/favourites', undefined, traveller)).body;
    expect(saved).toEqual([
      expect.objectContaining({ id: archived, title: 'Archived later', status: 'archived' }),
      expect.objectContaining({ id: suspended, title: 'Suspended later', status: 'suspended' }),
    ]);
  });

  it('shows each account its own favourites only, and asks a signed-in account', async () => {
    const api = await boot();
    const host = await tokenOf(api, 'host@example.com', ['host']);
    const ana = await tokenOf(api, 'ana@example.com');
    const bo = await tokenOf(api, 'bo@example.com');
    const id = await listing(api, host);
    await call(api, 'POST', `/listings/${id}/favourite`, undefined, ana);

    expect((await call(api, 'GET', '/favourites', undefined, bo)).body).toEqual([]);
    expect((await call(api, 'GET', '/favourites', undefined, ana)).body).toHaveLength(1);

    expect((await call(api, 'GET', '/favourites')).status).toBe(401);
    expect((await call(api, 'POST', `/listings/${id}/favourite`)).status).toBe(401);
    expect((await call(api, 'POST', `/listings/${id}/unfavourite`)).status).toBe(401);
  });
});
