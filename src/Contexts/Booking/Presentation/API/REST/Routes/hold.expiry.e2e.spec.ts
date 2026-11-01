import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';
import { jest } from '@jest/globals';

/**
 * A hold ends when its time has passed (ADR 24): its nights are free at once, with no sweep, and it is no longer listed as the
 * traveller's. The deployment's HOLD_TTL_SECONDS is one second here, so the test moves the clock past it.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-hold-expiry-')), 'openstay.sqlite');

beforeAll(() => freezeClockAt('2026-06-20T10:00:00.000Z'));
afterAll(() => releaseClock());

beforeAll(async () => {
  process.env.DATABASE_PATH = databasePath;
  process.env.HOLD_TTL_SECONDS = '1';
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

async function accountWith(email: string, roles: string[]): Promise<string> {
  await command('POST', '/accounts', { email, password: 'correct horse', roles });
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  return token;
}

describe('a hold whose time has passed', () => {
  it('frees its nights and is no longer listed as running', async () => {
    const host = await accountWith('ines.expiry@example.org', ['host']);
    const tomas = await accountWith('tomas.expiry@example.org', ['traveller']);
    const rita = await accountWith('rita.expiry@example.org', ['traveller']);
    const created = await command(
      'POST',
      '/listings',
      {
        title: 'Expiring loft',
        city: 'Lisbon',
        capacity: 4,
        nightlyPrice: 12000,
        cleaningFee: 3000,
        cancellationPolicy: 'moderate',
      },
      host,
    );
    const listingId = created.result as string;
    expect((await command('POST', `/listings/${listingId}/publish`, undefined, host)).status).toBe('SUCCESS');

    const made = await command(
      'POST',
      '/holds',
      { listingId, checkIn: '2026-07-10', checkOut: '2026-07-12', guests: 2 },
      tomas,
    );
    expect(made.status).toBe('SUCCESS');
    const quoteWhileHeld = await command(
      'POST',
      '/quotes',
      { listingId, checkIn: '2026-07-10', checkOut: '2026-07-12', guests: 2 },
      rita,
    );
    expect(quoteWhileHeld.status).toBe('ERROR');

    // A second later the hold's time has passed: nothing needs to sweep it for its nights to be free.
    jest.setSystemTime(new Date('2026-06-20T10:00:02.000Z'));

    expect(await (await call('GET', '/holds/mine', undefined, tomas)).json()).toEqual([]);
    const quoteAfter = await command(
      'POST',
      '/quotes',
      { listingId, checkIn: '2026-07-10', checkOut: '2026-07-12', guests: 2 },
      rita,
    );
    expect(quoteAfter.status).toBe('SUCCESS');
    expect((await command('POST', `/holds/${made.result}/release`, undefined, tomas)).status).toBe('ERROR');
  });
});
