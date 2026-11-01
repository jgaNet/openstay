import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * A request nobody decides expires (ADR 8). The validity of a request is a fact of the deployment
 * (BOOKING_REQUEST_TTL_SECONDS), so this runs its own application with a one-second wait. The sweep is run here as the timer
 * would run it: it expires the request, and frees its nights for good.
 */
let app: FastifyApplication;
let api: string;
let sweep: typeof import('@Contexts/Booking/module.local').expireBookingRequests;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-request-expiry-')), 'openstay.sqlite');

beforeAll(() => freezeClockAt('2098-12-15T10:00:00.000Z'));
afterAll(() => releaseClock());

beforeAll(async () => {
  process.env.DATABASE_PATH = databasePath;
  process.env.BOOKING_REQUEST_TTL_SECONDS = '1';
  // Both are imported here, once, so that the application and the sweep share one module registry and one database connection
  // (the test runner resets the registry before each test).
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  ({ expireBookingRequests: sweep } = await import('@Contexts/Booking/module.local'));
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

async function call(method: string, path: string, body?: unknown, token?: string) {
  return fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function outcome(operationId: string, token?: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const response = await fetch(`${api}/operations/${operationId}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const body = await response.json();
    if (body.status !== 'PENDING') return body;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('the operation never ended');
}

async function command(method: string, path: string, body?: unknown, token?: string) {
  const response = await call(method, path, body, token);
  expect(response.status).toBe(202);
  return outcome((await response.json()).operationId, token);
}

async function accountWith(email: string, roles: string[]): Promise<string> {
  expect((await command('POST', '/accounts', { email, password: 'correct horse', roles })).status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  return token;
}

const STAY = { checkIn: '2099-10-02', checkOut: '2099-10-04' };

describe('a request nobody decides', () => {
  it('reads as expired once its time is up, cannot be decided, and frees its nights when the sweep runs', async () => {
    const host = await accountWith('ana.host@example.org', ['host']);
    const first = await accountWith('bruno.traveller@example.org', ['traveller']);
    const second = await accountWith('carla.traveller@example.org', ['traveller']);

    const created = await command(
      'POST',
      '/listings',
      {
        title: 'Hill house',
        city: 'Porto',
        capacity: 4,
        nightlyPrice: 9000,
        cleaningFee: 2000,
        cancellationPolicy: 'flexible',
      },
      host,
    );
    const listingId = created.result as string;
    expect((await command('POST', `/listings/${listingId}/publish`, undefined, host)).status).toBe('SUCCESS');
    expect((await command('PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, host)).status).toBe(
      'SUCCESS',
    );

    const quoted = await command('POST', '/quotes', { listingId, ...STAY, guests: 2 }, first);
    const waiting = (await command('POST', '/bookings', { quoteId: quoted.result }, first)).result as string;
    expect((await (await call('GET', `/bookings/${waiting}`, undefined, first)).json()).status).toBe('requested');

    await new Promise(resolve => setTimeout(resolve, 1100));

    const shown = await (await call('GET', `/bookings/${waiting}`, undefined, first)).json();
    expect(shown.status).toBe('expired');
    expect(shown.expiresAt).toBeNull();
    expect((await command('POST', `/bookings/${waiting}/accept`, undefined, host)).status).toBe('ERROR');
    expect((await command('POST', `/bookings/${waiting}/decline`, undefined, host)).status).toBe('ERROR');

    expect(await sweep.run(app.executionContext('test-sweep'))).toBe(1);
    expect(await sweep.run(app.executionContext('test-sweep'))).toBe(0);
    expect((await (await call('GET', `/bookings/${waiting}`, undefined, first)).json()).status).toBe('expired');

    const nights = await (
      await call('GET', `/listings/${listingId}/calendar?from=${STAY.checkIn}&to=${STAY.checkOut}`, undefined, host)
    ).json();
    expect(nights.every((night: { available: boolean }) => night.available)).toBe(true);

    const requoted = await command('POST', '/quotes', { listingId, ...STAY, guests: 2 }, second);
    expect(requoted.status).toBe('SUCCESS');
    const taken = await command('POST', '/bookings', { quoteId: requoted.result }, second);
    expect(taken.status).toBe('SUCCESS');
    expect((await (await call('GET', `/bookings/${taken.result}`, undefined, second)).json()).status).toBe('requested');
  });
});
