import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * A quote stops being valid when its time is up, and a booking from it is then refused. The validity is a fact of the
 * deployment (QUOTE_TTL_SECONDS), so this runs its own application with a one-second validity.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-expiry-')), 'openstay.sqlite');

beforeAll(() => freezeClockAt('2098-12-15T10:00:00.000Z'));
afterAll(() => releaseClock());

beforeAll(async () => {
  process.env.DATABASE_PATH = databasePath;
  process.env.QUOTE_TTL_SECONDS = '1';
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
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

describe('a quote that is no longer valid', () => {
  it('cannot be booked from once its validity is up', async () => {
    const email = 'lena.traveller@example.org';
    expect((await command('POST', '/accounts', { email, password: 'correct horse', roles: ['host'] })).status).toBe(
      'SUCCESS',
    );
    const hostToken = (await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json())
      .token;
    const listed = await command(
      'POST',
      '/listings',
      {
        title: 'Short-lived',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 9000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      hostToken,
    );
    await command('POST', `/listings/${listed.result}/publish`, undefined, hostToken);

    const travellerEmail = 'noor.traveller@example.org';
    await command('POST', '/accounts', { email: travellerEmail, password: 'correct horse', roles: ['traveller'] });
    const travellerToken = (
      await (await call('POST', '/accounts/login', { email: travellerEmail, password: 'correct horse' })).json()
    ).token;

    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: listed.result, checkIn: '2099-07-02', checkOut: '2099-07-03', guests: 1 },
      travellerToken,
    );
    expect(quoted.status).toBe('SUCCESS');

    await new Promise(resolve => setTimeout(resolve, 1100));
    const done = await command('POST', '/bookings', { quoteId: quoted.result }, travellerToken);
    expect(done.status).toBe('ERROR');
    expect(done.error?.type).toBe('QuoteExpired');
  });
});
