import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * The seasonal prices over HTTP: a host sets and clears the seasons of its listing, anyone who sees it reads the
 * price of each night, and what is refused is refused with its name. The application boots on a free port over a
 * database file of its own.
 */
describe('the seasonal prices API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'seasonal-prices-e2e-secret';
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

  const tokenFor = async (api: string, email: string, roles: string[]) => {
    await call(api, 'POST', '/accounts', { email, password: 'a long password', roles });
    const signedIn = await call(api, 'POST', '/accounts/login', { email, password: 'a long password' });
    return signedIn.body.token as string;
  };

  const listing = async (api: string, token: string) => {
    const drafted = await call(
      api,
      'POST',
      '/listings',
      {
        title: 'Sea view flat',
        city: 'Lisbon',
        capacity: 4,
        nightlyPrice: 12000,
        cleaningFee: 3000,
        cancellationPolicy: 'moderate',
      },
      token,
    );
    await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token);
    return drafted.body.id as string;
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-seasons-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.TOKEN_SECRET;
  });

  it('lets only the host set and clear seasons, and answers each refusal with its name', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'season-host@example.com', ['host']);
    const other = await tokenFor(api, 'season-other@example.com', ['host']);
    const id = await listing(api, host);
    const season = { from: '2030-08-01', to: '2030-08-10', nightlyPrice: 20000 };

    expect((await call(api, 'POST', `/listings/${id}/seasonal-prices`, season, other)).status).toBe(403);
    expect((await call(api, 'POST', `/listings/${id}/seasonal-prices`, season)).status).toBe(401);
    expect((await call(api, 'POST', `/listings/${id}/seasonal-prices/clear`, season, other)).status).toBe(403);

    const cheap = await call(api, 'POST', `/listings/${id}/seasonal-prices`, { ...season, nightlyPrice: 99 }, host);
    expect(cheap.status).toBe(422);
    expect(cheap.body.message).toBe('A seasonal nightly price is a whole number of cents, at least 100');

    const empty = await call(api, 'POST', `/listings/${id}/seasonal-prices`, { ...season, to: season.from }, host);
    expect(empty.status).toBe(422);

    const tooLong = await call(api, 'POST', `/listings/${id}/seasonal-prices`, { ...season, to: '2031-08-02' }, host);
    expect(tooLong.status).toBe(422);

    const missing = await call(api, 'POST', `/listings/${id}/seasonal-prices`, { from: season.from }, host);
    expect(missing.status).toBe(400);
  });

  it('reads the price of each night in date order, and a stranger reads it of a published listing only', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'read-host@example.com', ['host']);
    const stranger = await tokenFor(api, 'read-stranger@example.com', ['traveller']);
    const id = await listing(api, host);
    await call(
      api,
      'POST',
      `/listings/${id}/seasonal-prices`,
      { from: '2030-08-02', to: '2030-08-03', nightlyPrice: 20000 },
      host,
    );

    const read = await call(api, 'GET', `/listings/${id}/prices?from=2030-08-01&to=2030-08-04`, undefined, stranger);
    expect(read.status).toBe(200);
    expect(read.body).toEqual([
      { date: '2030-08-01', nightlyPrice: 12000 },
      { date: '2030-08-02', nightlyPrice: 20000 },
      { date: '2030-08-03', nightlyPrice: 12000 },
    ]);

    expect(
      (await call(api, 'GET', `/listings/${id}/prices?from=2030-08-03&to=2030-08-03`, undefined, stranger)).status,
    ).toBe(422);
    expect((await call(api, 'GET', `/listings/${id}/prices?from=2030-08-01`, undefined, stranger)).status).toBe(400);
    expect(
      (await call(api, 'GET', `/listings/unknown/prices?from=2030-08-01&to=2030-08-02`, undefined, stranger)).status,
    ).toBe(404);
  });
});
