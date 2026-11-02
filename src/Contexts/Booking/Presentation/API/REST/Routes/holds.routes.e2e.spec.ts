import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { inWindow } from './fixtureDays';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * Holds over the API: a traveller holds the nights of a stay while they decide; nobody else can quote, book or hold them
 * meanwhile; the holder quotes and books them; a booking uses the hold up and frees the rest; a release frees the nights at
 * once; and a traveller holds at most three stays at a time.
 */
describe('holds over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<{ api: string; app: FastifyApplication }> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'hold-e2e-secret';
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
        cleaningFee: 2500,
        cancellationPolicy: 'moderate',
      },
      token,
    );
    expect(drafted.status).toBe(201);
    expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token)).status).toBe(204);
    return drafted.body.id as string;
  };

  const hold = (api: string, token: string, listingId: string, checkIn: string, checkOut: string) =>
    call(api, 'POST', '/holds', { listingId, checkIn, checkOut, guests: 2 }, token);

  const quoteFor = (api: string, token: string, listingId: string, checkIn: string, checkOut: string) =>
    call(api, 'POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-hold-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
  });

  it('a hold keeps its nights from everyone else, and lets its traveller quote and book them', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'hold-host@example.test', ['host']);
    const holder = await tokenFor(api, 'hold-holder@example.test', ['traveller']);
    const other = await tokenFor(api, 'hold-other@example.test', ['traveller']);
    const id = await listing(api, host);

    const held = await hold(api, holder, id, inWindow('2030-06-01'), inWindow('2030-06-04'));
    expect(held.status).toBe(201);
    expect(held.body.id).toEqual(expect.any(String));

    // The nights are taken for everyone else: a quote, a hold and a block are refused; a search would not find them.
    expect((await quoteFor(api, other, id, inWindow('2030-06-02'), inWindow('2030-06-03'))).status).toBe(422);
    expect((await hold(api, other, id, inWindow('2030-06-01'), inWindow('2030-06-02'))).status).toBe(422);
    expect(
      (
        await call(
          api,
          'POST',
          `/listings/${id}/block`,
          { from: inWindow('2030-06-01'), to: inWindow('2030-06-02') },
          host,
        )
      ).status,
    ).toBe(422);

    // The holder quotes the nights they hold, and books them: the hold is used up.
    const quoted = await quoteFor(api, holder, id, inWindow('2030-06-01'), inWindow('2030-06-04'));
    expect(quoted.status).toBe(201);
    const booked = await call(api, 'POST', '/bookings', { quoteId: quoted.body.id }, holder);
    expect(booked.status).toBe(201);

    const mine = await call(api, 'GET', '/holds/mine', undefined, holder);
    expect(mine.status).toBe(200);
    expect(mine.body).toEqual([]);
    expect((await quoteFor(api, other, id, inWindow('2030-06-02'), inWindow('2030-06-03'))).status).toBe(422);
  });

  it('a release frees the nights at once, and a released hold cannot be released again', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'release-host@example.test', ['host']);
    const holder = await tokenFor(api, 'release-holder@example.test', ['traveller']);
    const other = await tokenFor(api, 'release-other@example.test', ['traveller']);
    const stranger = await tokenFor(api, 'release-stranger@example.test', ['traveller']);
    const id = await listing(api, host);

    const held = await hold(api, holder, id, inWindow('2030-06-01'), inWindow('2030-06-03'));
    expect(held.status).toBe(201);
    expect((await quoteFor(api, other, id, inWindow('2030-06-01'), inWindow('2030-06-02'))).status).toBe(422);

    // Another traveller cannot release it: it does not exist for them.
    expect((await call(api, 'POST', `/holds/${held.body.id}/release`, undefined, stranger)).status).toBe(404);

    const release = await call(api, 'POST', `/holds/${held.body.id}/release`, undefined, holder);
    expect(release.status).toBe(204);
    expect((await quoteFor(api, other, id, inWindow('2030-06-01'), inWindow('2030-06-02'))).status).toBe(201);
    expect((await call(api, 'POST', `/holds/${held.body.id}/release`, undefined, holder)).status).toBe(409);
  });

  it('lists the holds a traveller has running, and refuses a fourth', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'limit-host@example.test', ['host']);
    const holder = await tokenFor(api, 'limit-holder@example.test', ['traveller']);
    const id = await listing(api, host);

    const stays = [
      ['2030-06-01', '2030-06-02'],
      ['2030-06-05', '2030-06-06'],
      ['2030-06-10', '2030-06-11'],
    ];
    for (const [checkIn, checkOut] of stays) {
      expect((await hold(api, holder, id, inWindow(checkIn), inWindow(checkOut))).status).toBe(201);
    }

    const mine = await call(api, 'GET', '/holds/mine', undefined, holder);
    expect(mine.status).toBe(200);
    expect(mine.body).toHaveLength(3);
    expect(mine.body[0]).toMatchObject({
      listingId: id,
      checkIn: inWindow('2030-06-01'),
      checkOut: inWindow('2030-06-02'),
      guests: 2,
    });
    expect(Date.parse(mine.body[0].expiresAt)).toBeGreaterThan(Date.now());

    expect((await hold(api, holder, id, inWindow('2030-06-15'), inWindow('2030-06-16'))).status).toBe(409);
  });

  it('a traveller who is not signed in is refused', async () => {
    const { api } = await boot();
    expect((await call(api, 'GET', '/holds/mine')).status).toBe(401);
    expect(
      (await call(api, 'POST', '/holds', { listingId: 'x', checkIn: '2030-06-01', checkOut: '2030-06-02', guests: 1 }))
        .status,
    ).toBe(401);
  });
});
