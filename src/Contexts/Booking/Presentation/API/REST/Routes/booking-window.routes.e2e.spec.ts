import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * The booking window over HTTP: a quote for a stay with less notice, or further ahead, than the listing takes is refused,
 * a search for such dates does not find the listing, and a search for dates the window takes still finds it (ADR 21).
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-booking-window-')), 'openstay.sqlite');

// Today is 1 November 2026: the stays below are counted from it, in UTC.
beforeAll(() => freezeClockAt('2026-11-01T10:00:00.000Z'));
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
  nightlyPrice: 10000,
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
  const done = await command('POST', '/accounts', { email, password: 'correct horse', roles });
  expect(done.status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  return token;
}

async function quote(token: string, listingId: string, checkIn: string, checkOut: string) {
  return command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token);
}

async function foundIn(query: string): Promise<string[]> {
  const body = (await (await call('GET', `/listings?${query}`)).json()) as { id: string }[];
  return body.map(item => item.id);
}

describe('booking window on a stay', () => {
  let host: string;
  let traveller: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith('ines.window@example.org', ['host']);
    traveller = await accountWith('tomas.window@example.org', ['traveller']);
    loft = (await command('POST', '/listings', LOFT, host)).result as string;
    expect((await command('POST', `/listings/${loft}/publish`, undefined, host)).status).toBe('SUCCESS');
    expect(
      (await command('PUT', `/listings/${loft}/booking-window`, { minNoticeDays: 3, maxAdvanceDays: 30 }, host)).status,
    ).toBe('SUCCESS');
  });

  it('is read on the listing as the host set it', async () => {
    const shown = await (await call('GET', `/listings/${loft}`, undefined, host)).json();
    expect(shown.bookingWindow).toEqual({ minNoticeDays: 3, maxAdvanceDays: 30 });
  });

  it('refuses a quote for a stay that starts with less notice than the listing takes', async () => {
    expect((await quote(traveller, loft, '2026-11-02', '2026-11-04')).status).toBe('ERROR');
  });

  it('refuses a quote for a stay that starts further ahead than the listing takes', async () => {
    expect((await quote(traveller, loft, '2027-03-01', '2027-03-03')).status).toBe('ERROR');
  });

  it('gives a quote for a stay the window takes', async () => {
    expect((await quote(traveller, loft, '2026-11-10', '2026-11-12')).status).toBe('SUCCESS');
  });

  it('does not find the listing for dates the window refuses, and finds it for dates it takes', async () => {
    expect(await foundIn('city=Lisbon&checkIn=2026-11-02&checkOut=2026-11-04&guests=2')).not.toContain(loft);
    expect(await foundIn('city=Lisbon&checkIn=2027-03-01&checkOut=2027-03-03&guests=2')).not.toContain(loft);
    expect(await foundIn('city=Lisbon&checkIn=2026-11-10&checkOut=2026-11-12&guests=2')).toContain(loft);
  });
});
