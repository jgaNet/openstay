import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * Changing several calendars at once (ADR 26): a host blocks the same nights, or prices them as a season, in several
 * listings with one request; every listing changes or none does.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-bulk-')), 'openstay.sqlite');

// The nights below are in July 2026: the clock is set to June 2026, so each one is ahead of today (ADR 21).
beforeAll(() => freezeClockAt('2026-06-20T10:00:00.000Z'));
afterAll(() => releaseClock());

beforeAll(async () => {
  process.env.DATABASE_PATH = databasePath;
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const LOFT = {
  title: 'Canal-side loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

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

/** Reads an operation until it has an outcome. */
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

/** Sends a change, and waits for its outcome. */
async function command(method: string, path: string, body?: unknown, token?: string) {
  const response = await call(method, path, body, token);
  expect(response.status).toBe(202);
  return outcome((await response.json()).operationId, token);
}

async function accountWith(email: string, roles: string[]): Promise<string> {
  const done = await command('POST', '/accounts', { email, password: 'correct horse', roles });
  expect(done.status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  return token;
}

/** Drafts a listing and, unless told otherwise, publishes it. Answers its id. */
async function listing(token: string, changes: Record<string, unknown> = {}, publish = true): Promise<string> {
  const done = await command('POST', '/listings', { ...LOFT, ...changes }, token);
  expect(done.status).toBe('SUCCESS');
  const id = done.result as string;
  if (publish) expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

const blockMany = (ids: string[], from: string, to: string, token?: string) =>
  command('POST', '/hosts/me/block', { listingIds: ids, from, to }, token);
const seasonMany = (ids: string[], from: string, to: string, nightlyPrice: number, token?: string) =>
  command('POST', '/hosts/me/seasonal-prices', { listingIds: ids, from, to, nightlyPrice }, token);
const availability = async (id: string, from: string, to: string) =>
  (
    (await (await call('GET', `/listings/${id}/calendar?from=${from}&to=${to}`)).json()) as { available: boolean }[]
  ).map(n => n.available);
const priceOf = async (id: string, from: string, to: string) =>
  (
    (await (await call('GET', `/listings/${id}/prices?from=${from}&to=${to}`, undefined, host)).json()) as {
      nightlyPrice: number;
    }[]
  ).map(n => n.nightlyPrice);

let host: string;
let stranger: string;
let traveller: string;
let a: string;
let b: string;
let theirs: string;

describe('several calendars at once', () => {
  beforeAll(async () => {
    host = await accountWith('bulk.host@example.org', ['host']);
    stranger = await accountWith('bulk.other@example.org', ['host']);
    traveller = await accountWith('bulk.traveller@example.org', ['traveller']);
    a = await listing(host, { title: 'Bulk A' });
    b = await listing(host, { title: 'Bulk B' });
    theirs = await listing(stranger, { title: 'Not mine' });
  });

  it('blocks the nights in every listing named', async () => {
    expect((await blockMany([a, b], '2026-07-02', '2026-07-04', host)).status).toBe('SUCCESS');
    expect(await availability(a, '2026-07-01', '2026-07-05')).toEqual([true, false, false, true]);
    expect(await availability(b, '2026-07-01', '2026-07-05')).toEqual([true, false, false, true]);
  });

  it("changes nothing when one listing is not the caller's, does not exist, or has a night taken", async () => {
    const foreign = await blockMany([a, b, theirs], '2026-08-02', '2026-08-04', host);
    expect(foreign.status).toBe('ERROR');
    const missing = await blockMany([a, '00000000-0000-4000-8000-000000000000'], '2026-08-02', '2026-08-04', host);
    expect(missing.error?.type).toBe('NotFound');

    expect(
      (
        await call(
          'POST',
          '/holds',
          { listingId: b, checkIn: '2026-08-03', checkOut: '2026-08-04', guests: 2 },
          traveller,
        )
      ).status,
    ).toBe(202);
    await new Promise(resolve => setTimeout(resolve, 200));
    const taken = await blockMany([a, b], '2026-08-02', '2026-08-05', host);
    expect(taken.status).toBe('ERROR');

    expect(await availability(a, '2026-08-02', '2026-08-05')).toEqual([true, true, true]);
  });

  it('names at least one listing', async () => {
    expect((await blockMany([], '2026-09-02', '2026-09-04', host)).error?.type).toBe('NoListingNamed');
    expect((await call('POST', '/hosts/me/block', { from: '2026-09-02', to: '2026-09-04' }, host)).status).toBe(400);
  });

  it('prices the nights as a season in every listing named, or in none', async () => {
    expect((await seasonMany([a, b], '2099-08-01', '2099-08-03', 20000, host)).status).toBe('SUCCESS');
    expect(await priceOf(a, '2099-08-01', '2099-08-03')).toEqual([20000, 20000]);
    expect(await priceOf(b, '2099-08-01', '2099-08-03')).toEqual([20000, 20000]);

    const refused = await seasonMany([a, b, theirs], '2099-09-01', '2099-09-03', 30000, host);
    expect(refused.error?.type).toBe('NotTheHost');
    expect(await priceOf(a, '2099-09-01', '2099-09-03')).toEqual([12000, 12000]);
    expect((await seasonMany([a, b], '2099-09-01', '2099-09-03', 1, host)).status).toBe('ERROR');
    expect(await priceOf(b, '2099-09-01', '2099-09-03')).toEqual([12000, 12000]);
  });
});
