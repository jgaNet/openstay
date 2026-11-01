import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * The history of a request nobody decides (ADR 8, ADR 10). The request's time is one second here, so the test waits for it. Before
 * the sweep runs, the history already shows the expiry, at the moment the request's time ran out; the sweep records that same
 * moment, and the history does not change.
 */
let app: FastifyApplication;
let api: string;
let sweep: typeof import('@Contexts/Booking/module.local').expireBookingRequests;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-history-expiry-')), 'openstay.sqlite');

beforeAll(() => freezeClockAt('2098-12-15T10:00:00.000Z'));
afterAll(() => releaseClock());

beforeAll(async () => {
  process.env.DATABASE_PATH = databasePath;
  process.env.BOOKING_REQUEST_TTL_SECONDS = '1';
  // Imported here, once, so that the application and the sweep share one module registry and one database connection.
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

async function accountWith(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  expect((await command('POST', '/accounts', { email, password: 'correct horse', roles })).status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  const me = await (await call('GET', '/accounts/me', undefined, token)).json();
  return { token, id: me.id };
}

describe('the history of a request nobody decides', () => {
  it('shows the expiry at the moment the request ran out, before and after the sweep records it', async () => {
    const host = await accountWith('ana.history-expiry@example.org', ['host']);
    const traveller = await accountWith('bruno.history-expiry@example.org', ['traveller']);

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
      host.token,
    );
    const listingId = created.result as string;
    expect((await command('POST', `/listings/${listingId}/publish`, undefined, host.token)).status).toBe('SUCCESS');
    expect((await command('PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, host.token)).status).toBe(
      'SUCCESS',
    );

    const quoted = await command(
      'POST',
      '/quotes',
      { listingId, checkIn: '2099-10-02', checkOut: '2099-10-04', guests: 2 },
      traveller.token,
    );
    const bookingId = (await command('POST', '/bookings', { quoteId: quoted.result }, traveller.token))
      .result as string;

    const waiting = await (await call('GET', `/bookings/${bookingId}`, undefined, traveller.token)).json();
    expect(waiting.status).toBe('requested');
    expect(typeof waiting.expiresAt).toBe('string');

    await new Promise(resolve => setTimeout(resolve, 1100));

    const expected = [
      { status: 'requested', by: traveller.id, at: expect.any(String) },
      { status: 'expired', by: null, at: waiting.expiresAt },
    ];
    const beforeSweep = await (await call('GET', `/bookings/${bookingId}/history`, undefined, traveller.token)).json();
    expect(beforeSweep).toEqual(expected);
    expect((await (await call('GET', `/bookings/${bookingId}`, undefined, host.token)).json()).contact).toBeUndefined();

    expect(await sweep.run(app.executionContext('test-sweep'))).toBe(1);

    const afterSweep = await (await call('GET', `/bookings/${bookingId}/history`, undefined, host.token)).json();
    expect(afterSweep).toEqual(expected);
  });
});
