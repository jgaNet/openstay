import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { inWindow } from './fixtureDays';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * A host blocks the same nights in several of their listings in one request, all or nothing: every listing named
 * changes, or none does. A listing the caller does not host, one that does not exist, and a night a traveller holds
 * each refuse the whole change, and the calendars the host reads afterwards show nothing changed.
 */
describe('blocking several calendars at once over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'bulk-calendar-e2e-secret';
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
    expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token)).status).toBe(204);
    return drafted.body.id as string;
  };

  const blockAll = (api: string, token: string, listingIds: string[], from: string, to: string) =>
    call(api, 'POST', '/hosts/me/block', { listingIds, from, to }, token);

  const availableOf = async (api: string, token: string, listingId: string, from: string, to: string) => {
    const read = await call(api, 'GET', `/listings/${listingId}/calendar?from=${from}&to=${to}`, undefined, token);
    expect(read.status).toBe(200);
    return (read.body as Array<{ date: string; available: boolean }>).map(night => night.available);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-bulk-calendar-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
  });

  it('blocks the same nights in every listing the host names', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'host@example.com', ['host']);
    const first = await listing(api, host);
    const second = await listing(api, host);
    const from = inWindow('2030-06-01');
    const to = inWindow('2030-06-03');

    expect((await blockAll(api, host, [first, second], from, to)).status).toBe(204);

    expect(await availableOf(api, host, first, from, to)).toEqual([false, false]);
    expect(await availableOf(api, host, second, from, to)).toEqual([false, false]);
  });

  it('changes none of the listings when one of them is not the caller’s', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'host@example.com', ['host']);
    const other = await tokenFor(api, 'other-host@example.com', ['host']);
    const mine = await listing(api, host);
    const theirs = await listing(api, other);
    const from = inWindow('2030-06-01');
    const to = inWindow('2030-06-03');

    expect((await blockAll(api, host, [mine, theirs], from, to)).status).toBe(403);

    expect(await availableOf(api, host, mine, from, to)).toEqual([true, true]);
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
    const place = await listing(api, owner);
    expect((await call(api, 'POST', `/listings/${place}/move-to-organisation`, { organisationId }, owner)).status).toBe(
      204,
    );
    const from = inWindow('2030-06-01');
    const to = inWindow('2030-06-03');

    expect((await blockAll(api, manager, [place], from, to)).status).toBe(403);
    expect(await availableOf(api, owner, place, from, to)).toEqual([true, true]);

    expect((await call(api, 'POST', `/listings/${place}/block`, { from, to }, manager)).status).toBe(204);
    expect(await availableOf(api, owner, place, from, to)).toEqual([false, false]);
  });

  it('changes none of the listings when one of them does not exist', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'host@example.com', ['host']);
    const mine = await listing(api, host);
    const from = inWindow('2030-06-01');
    const to = inWindow('2030-06-03');

    expect((await blockAll(api, host, ['unknown-listing', mine], from, to)).status).toBe(404);

    expect(await availableOf(api, host, mine, from, to)).toEqual([true, true]);
  });

  it('changes none of the listings when a night of one of them is held by a traveller', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'host@example.com', ['host']);
    const traveller = await tokenFor(api, 'traveller@example.com', ['traveller']);
    const free = await listing(api, host);
    const held = await listing(api, host);
    const checkIn = inWindow('2030-08-01');
    const checkOut = inWindow('2030-08-03');
    const hold = await call(api, 'POST', '/holds', { listingId: held, checkIn, checkOut, guests: 2 }, traveller);
    expect(hold.status).toBe(201);

    expect((await blockAll(api, host, [free, held], checkIn, checkOut)).status).toBe(422);

    expect(await availableOf(api, host, free, checkIn, checkOut)).toEqual([true, true]);
    expect(await availableOf(api, host, held, checkIn, checkOut)).toEqual([false, false]);
  });

  it('refuses a change that names no listing', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'host@example.com', ['host']);

    expect((await blockAll(api, host, [], inWindow('2030-06-01'), inWindow('2030-06-03'))).status).toBe(422);
  });

  it('refuses an anonymous caller', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'host@example.com', ['host']);
    const mine = await listing(api, host);

    expect((await blockAll(api, '', [mine], inWindow('2030-06-01'), inWindow('2030-06-03'))).status).toBe(401);
  });
});
