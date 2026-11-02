import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { inWindow } from './fixtureDays';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * Booking in request mode, over HTTP: a listing is instant until its host says otherwise; a request holds its nights
 * until its host accepts or declines it, or until it expires, with nobody acting; the nights of a request are not
 * bookable, quotable or blockable meanwhile, and are free again once it is declined or expired; and a host's change of
 * mode does not change a request already made.
 */
describe('booking requests over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<{ api: string; app: FastifyApplication }> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'request-e2e-secret';
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const app = await createApplication({ logger });
    await app.start(0);
    apps.push(app);
    return { api: `${app.address}/${app.apiPrefix}`, app };
  };

  const call = async (
    api: string,
    method: string,
    path: string,
    body?: unknown,
    token?: string,
    headers: Record<string, string> = {},
  ) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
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

  const quoteFor = (api: string, token: string, listingId: string, checkIn: string, checkOut: string) =>
    call(api, 'POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token);

  const bookStay = async (api: string, token: string, listingId: string, checkIn: string, checkOut: string) => {
    const quoted = await quoteFor(api, token, listingId, checkIn, checkOut);
    expect(quoted.status).toBe(201);
    return call(api, 'POST', '/bookings', { quoteId: quoted.body.id }, token);
  };

  const setMode = (api: string, token: string, listingId: string, mode: string) =>
    call(api, 'PUT', `/listings/${listingId}/booking-mode`, { mode }, token);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-request-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
    delete process.env.BOOKING_REQUEST_TTL_SECONDS;
  });

  it('a listing is instant until its host says request, and only its host can say so', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'mode-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'mode-traveller@example.test', ['traveller']);
    const id = await listing(api, host);

    expect((await call(api, 'GET', `/listings/${id}`, undefined, host)).body.bookingMode).toBe('instant');
    expect((await setMode(api, host, id, 'maybe')).status).toBe(422);
    expect((await setMode(api, traveller, id, 'request')).status).toBe(403);
    expect((await setMode(api, host, id, 'request')).status).toBe(204);
    expect((await call(api, 'GET', `/listings/${id}`, undefined, traveller)).body.bookingMode).toBe('request');
  });

  it('a request holds its nights until its host accepts it, and only the host decides', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'accept-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'accept-traveller@example.test', ['traveller']);
    const other = await tokenFor(api, 'accept-other@example.test', ['traveller']);
    const stranger = await tokenFor(api, 'accept-stranger@example.test', ['traveller']);
    const id = await listing(api, host);
    expect((await setMode(api, host, id, 'request')).status).toBe(204);

    const asked = await bookStay(api, traveller, id, inWindow('2030-06-01'), inWindow('2030-06-04'));
    expect(asked.status).toBe(201);
    const read = await call(api, 'GET', `/bookings/${asked.body.id}`, undefined, traveller);
    expect(read.body).toMatchObject({ status: 'requested' });
    expect(Date.parse(read.body.expiresAt)).toBeGreaterThan(Date.now());

    // The nights are held: another traveller cannot quote them, and the host cannot block them.
    expect((await quoteFor(api, other, id, inWindow('2030-06-02'), inWindow('2030-06-03'))).status).toBe(422);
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
    const calendar = await call(
      api,
      'GET',
      `/listings/${id}/calendar?from=${inWindow('2030-06-01')}&to=${inWindow('2030-06-04')}`,
      undefined,
      other,
    );
    expect(calendar.body.map((night: { date: string; available: boolean }) => [night.date, night.available])).toEqual([
      [inWindow('2030-06-01'), false],
      [inWindow('2030-06-02'), false],
      [inWindow('2030-06-03'), false],
    ]);

    expect((await call(api, 'POST', `/bookings/${asked.body.id}/accept`, undefined, traveller)).status).toBe(403);
    expect((await call(api, 'POST', `/bookings/${asked.body.id}/accept`, undefined, stranger)).status).toBe(404);
    expect((await call(api, 'POST', `/bookings/${asked.body.id}/accept`, undefined, host)).status).toBe(204);

    const confirmed = await call(api, 'GET', `/bookings/${asked.body.id}`, undefined, traveller);
    expect(confirmed.body.status).toBe('confirmed');
    expect(confirmed.body.expiresAt).toBeUndefined();
    expect((await call(api, 'POST', `/bookings/${asked.body.id}/accept`, undefined, host)).status).toBe(409);
    expect((await call(api, 'POST', `/bookings/${asked.body.id}/decline`, undefined, host)).status).toBe(409);
  });

  it('a declined request gives its nights back at once', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'decline-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'decline-traveller@example.test', ['traveller']);
    const other = await tokenFor(api, 'decline-other@example.test', ['traveller']);
    const id = await listing(api, host);
    await setMode(api, host, id, 'request');

    const asked = await bookStay(api, traveller, id, inWindow('2030-06-01'), inWindow('2030-06-04'));
    expect((await quoteFor(api, other, id, inWindow('2030-06-02'), inWindow('2030-06-03'))).status).toBe(422);

    expect((await call(api, 'POST', `/bookings/${asked.body.id}/decline`, undefined, host)).status).toBe(204);
    expect((await call(api, 'GET', `/bookings/${asked.body.id}`, undefined, traveller)).body.status).toBe('declined');

    expect((await bookStay(api, other, id, inWindow('2030-06-01'), inWindow('2030-06-04'))).status).toBe(201);
  });

  it('a change of mode does not change a request already made; a later booking follows the new mode', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'change-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'change-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    await setMode(api, host, id, 'request');
    const asked = await bookStay(api, traveller, id, inWindow('2030-06-01'), inWindow('2030-06-04'));

    expect((await setMode(api, host, id, 'instant')).status).toBe(204);

    expect((await call(api, 'GET', `/bookings/${asked.body.id}`, undefined, traveller)).body.status).toBe('requested');
    const later = await bookStay(api, traveller, id, inWindow('2030-07-01'), inWindow('2030-07-03'));
    expect((await call(api, 'GET', `/bookings/${later.body.id}`, undefined, traveller)).body.status).toBe('confirmed');
  });

  it('a request nobody decides expires at its time: it reads expired, its nights are free, and the sweep records it once', async () => {
    process.env.BOOKING_REQUEST_TTL_SECONDS = '1';
    const { api, app } = await boot();
    const host = await tokenFor(api, 'expire-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'expire-traveller@example.test', ['traveller']);
    const other = await tokenFor(api, 'expire-other@example.test', ['traveller']);
    const id = await listing(api, host);
    await setMode(api, host, id, 'request');
    const asked = await bookStay(api, traveller, id, inWindow('2030-06-01'), inWindow('2030-06-04'));
    expect(asked.status).toBe(201);

    await new Promise(resolve => setTimeout(resolve, 1200));

    const read = await call(api, 'GET', `/bookings/${asked.body.id}`, undefined, traveller);
    expect(read.body.status).toBe('expired');
    expect(read.body.expiresAt).toBeUndefined();
    expect((await call(api, 'POST', `/bookings/${asked.body.id}/accept`, undefined, host)).status).toBe(409);
    expect((await call(api, 'POST', `/bookings/${asked.body.id}/decline`, undefined, host)).status).toBe(409);

    expect((await bookStay(api, other, id, inWindow('2030-06-01'), inWindow('2030-06-04'))).status).toBe(201);

    const { bookingRequestSweep } = await import('@Contexts/Booking/module.local');
    expect(await bookingRequestSweep.run(app.executionContext('sweep-test'))).toBe(1);
    expect(await bookingRequestSweep.run(app.executionContext('sweep-test'))).toBe(0);
    expect((await call(api, 'GET', `/bookings/${asked.body.id}`, undefined, traveller)).body.status).toBe('expired');
  });
});
