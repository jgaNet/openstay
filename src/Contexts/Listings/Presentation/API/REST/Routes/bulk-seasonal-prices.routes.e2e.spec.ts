import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * A host sets one seasonal price in several of their listings in one request, all or nothing: every listing named
 * takes the season, or none does. A listing the caller does not host, a season that is refused, and an empty request
 * each change none of them, and the prices read afterwards show it.
 */
describe('setting seasonal prices in several listings at once over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'bulk-seasonal-prices-e2e-secret';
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

  const listing = async (api: string, token: string, publish = false) => {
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
      },
      token,
    );
    expect(drafted.status).toBe(201);
    if (publish) {
      expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token)).status).toBe(204);
    }
    return drafted.body.id as string;
  };

  const setInListings = (api: string, token: string | undefined, listingIds: string[], nightlyPrice = 12000) =>
    call(
      api,
      'POST',
      '/hosts/me/seasonal-prices',
      { listingIds, from: '2030-08-01', to: '2030-08-03', nightlyPrice },
      token,
    );

  const pricesOf = async (api: string, token: string, listingId: string) => {
    const read = await call(
      api,
      'GET',
      `/listings/${listingId}/prices?from=2030-08-01&to=2030-08-03`,
      undefined,
      token,
    );
    expect(read.status).toBe(200);
    return (read.body as Array<{ date: string; nightlyPrice: number }>).map(night => night.nightlyPrice);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-bulk-seasonal-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
  });

  it('sets the same seasonal price for the nights of every listing the host names', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'host@example.com', ['host']);
    const first = await listing(api, host);
    const second = await listing(api, host);

    expect((await setInListings(api, host, [first, second])).status).toBe(204);

    expect(await pricesOf(api, host, first)).toEqual([12000, 12000]);
    expect(await pricesOf(api, host, second)).toEqual([12000, 12000]);
  });

  it('changes none of the listings when one of them is not the caller’s', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'host@example.com', ['host']);
    const other = await tokenFor(api, 'other-host@example.com', ['host']);
    const mine = await listing(api, host);
    const theirs = await listing(api, other, true);

    expect((await setInListings(api, host, [mine, theirs])).status).toBe(403);

    expect(await pricesOf(api, host, mine)).toEqual([10000, 10000]);
  });

  it('refuses a manager of the organisation, who hosts none of its listings, and changes none; the listing’s own route still serves the manager', async () => {
    const api = await boot();
    const owner = await tokenFor(api, 'host@example.com', ['host']);
    const manager = await tokenFor(api, 'manager@example.com', ['traveller']);
    const organisationId = (await call(api, 'POST', '/organisations', { name: 'Team' }, owner)).body.id as string;
    expect(
      (
        await call(
          api,
          'POST',
          `/organisations/${organisationId}/members`,
          { email: 'manager@example.com', role: 'manager' },
          owner,
        )
      ).status,
    ).toBe(204);
    const place = await listing(api, owner, true);
    expect((await call(api, 'POST', `/listings/${place}/move-to-organisation`, { organisationId }, owner)).status).toBe(
      204,
    );

    expect((await setInListings(api, manager, [place])).status).toBe(403);
    expect(await pricesOf(api, owner, place)).toEqual([10000, 10000]);

    const season = { from: '2030-08-01', to: '2030-08-03', nightlyPrice: 12000 };
    expect((await call(api, 'POST', `/listings/${place}/seasonal-prices`, season, manager)).status).toBe(204);
    expect(await pricesOf(api, owner, place)).toEqual([12000, 12000]);
  });

  it('changes none of the listings when one of them does not exist', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'host@example.com', ['host']);
    const mine = await listing(api, host);

    expect((await setInListings(api, host, [mine, 'unknown-listing'])).status).toBe(404);

    expect(await pricesOf(api, host, mine)).toEqual([10000, 10000]);
  });

  it('refuses a season that is not allowed, and changes none of the listings', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'host@example.com', ['host']);
    const mine = await listing(api, host);

    expect((await setInListings(api, host, [mine], 50)).status).toBe(422);

    expect(await pricesOf(api, host, mine)).toEqual([10000, 10000]);
  });

  it('refuses a change that names no listing', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'host@example.com', ['host']);

    expect((await setInListings(api, host, [])).status).toBe(422);
  });

  it('refuses an anonymous caller', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'host@example.com', ['host']);
    const mine = await listing(api, host);

    expect((await setInListings(api, undefined, [mine])).status).toBe(401);
  });
});
