import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { inWindow } from './fixtureDays';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/** A host's dashboard over HTTP: the bookings of all their listings over a range, and each listing's occupancy. */
describe("a host's dashboard over the API", () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<{ api: string; app: FastifyApplication }> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'dashboard-e2e-secret';
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const app = await createApplication({ logger });
    await app.start(0);
    apps.push(app);
    return { api: `${app.address}/${app.apiPrefix}`, app };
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

  const listing = async (api: string, token: string, mode: 'instant' | 'request') => {
    const drafted = await call(
      api,
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 4,
        nightlyPrice: 10000,
        cleaningFee: 2500,
        cancellationPolicy: 'moderate',
      },
      token,
    );
    expect(drafted.status).toBe(201);
    expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token)).status).toBe(204);
    if (mode === 'request') {
      expect((await call(api, 'PUT', `/listings/${drafted.body.id}/booking-mode`, { mode }, token)).status).toBe(204);
    }
    return drafted.body.id as string;
  };

  const bookStay = async (api: string, token: string, listingId: string, checkIn: string, checkOut: string) => {
    const quoted = await call(api, 'POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token);
    expect(quoted.status).toBe(201);
    const asked = await call(api, 'POST', '/bookings', { quoteId: quoted.body.id }, token);
    expect(asked.status).toBe(201);
    return asked.body.id as string;
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-dashboard-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
  });

  it('lists the bookings of all the host listings sharing a night with the range, and the occupancy of each listing', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'dash-host@example.test', ['host']);
    const other = await tokenFor(api, 'dash-other@example.test', ['host']);
    const traveller = await tokenFor(api, 'dash-traveller@example.test', ['traveller']);
    const a = await listing(api, host, 'instant');
    const b = await listing(api, host, 'request');
    const foreign = await listing(api, other, 'instant');
    const late = await bookStay(api, traveller, a, inWindow('2030-06-10'), inWindow('2030-06-12'));
    const early = await bookStay(api, traveller, b, inWindow('2030-06-03'), inWindow('2030-06-05'));
    await bookStay(api, traveller, foreign, inWindow('2030-06-03'), inWindow('2030-06-05'));
    const outside = await bookStay(api, traveller, a, inWindow('2030-07-01'), inWindow('2030-07-03'));
    expect(outside).toBeDefined();
    expect(
      (
        await call(
          api,
          'POST',
          `/listings/${a}/block`,
          { from: inWindow('2030-06-20'), to: inWindow('2030-06-22') },
          host,
        )
      ).status,
    ).toBe(204);

    const range = `from=${inWindow('2030-06-01')}&to=${inWindow('2030-06-21')}`;
    const bookings = await call(api, 'GET', `/hosts/me/bookings?${range}`, undefined, host);
    expect(bookings.status).toBe(200);
    expect(bookings.body.map((x: { id: string }) => x.id)).toEqual([early, late]);

    const occupancy = await call(api, 'GET', `/hosts/me/occupancy?${range}`, undefined, host);
    expect(occupancy.status).toBe(200);
    const byId = new Map(occupancy.body.map((x: { listingId: string }) => [x.listingId, x]));
    expect(occupancy.body.map((x: { listingId: string }) => x.listingId)).toEqual([a, b].sort());
    expect(byId.get(a)).toEqual({ listingId: a, availableNights: 19, bookedNights: 2, occupancy: 10 });
    // b's booking is a request: it takes no confirmed night
    expect(byId.get(b)).toEqual({ listingId: b, availableNights: 20, bookedNights: 0, occupancy: 0 });
  });

  it('refuses an account that is not a host, a caller who is not signed in, and a range that makes no sense', async () => {
    const { api } = await boot();
    const traveller = await tokenFor(api, 'dash-nohost@example.test', ['traveller']);
    const host = await tokenFor(api, 'dash-host2@example.test', ['host']);
    const range = `from=${inWindow('2030-06-01')}&to=${inWindow('2030-06-05')}`;
    for (const path of ['bookings', 'occupancy']) {
      expect((await call(api, 'GET', `/hosts/me/${path}?${range}`, undefined, traveller)).status).toBe(403);
      expect((await call(api, 'GET', `/hosts/me/${path}?${range}`)).status).toBe(401);
      expect((await call(api, 'GET', `/hosts/me/${path}?from=2030-06-05&to=2030-06-01`, undefined, host)).status).toBe(
        400,
      );
      expect((await call(api, 'GET', `/hosts/me/${path}`, undefined, host)).status).toBe(400);
      expect((await call(api, 'GET', `/hosts/me/${path}?${range}`, undefined, host)).body).toEqual([]);
    }
  });
});
