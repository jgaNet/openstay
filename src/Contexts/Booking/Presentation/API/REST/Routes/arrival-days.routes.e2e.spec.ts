import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * The arrival days over HTTP: a quote for a stay that starts or ends on a day the listing does not take is refused, a
 * search for such dates does not find the listing, and a stay on the days it takes is quoted and found (ADR 22).
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-arrival-days-booking-')), 'openstay.sqlite');

beforeAll(async () => {
  process.env.DATABASE_PATH = databasePath;
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

// 1 November 2026 is a Sunday: the stays below start on a Saturday or a Sunday of the week that follows (UTC, ADR 22).
beforeAll(() => freezeClockAt('2026-11-01T10:00:00.000Z'));
afterAll(() => releaseClock());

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

describe('arrival days on a stay', () => {
  let host: string;
  let traveller: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith('ines.arrival@example.org', ['host']);
    traveller = await accountWith('tomas.arrival@example.org', ['traveller']);
    loft = (await command('POST', '/listings', LOFT, host)).result as string;
    expect((await command('POST', `/listings/${loft}/publish`, undefined, host)).status).toBe('SUCCESS');
    expect(
      (
        await command(
          'PUT',
          `/listings/${loft}/arrival-days`,
          { checkInDays: ['saturday'], checkOutDays: ['monday'] },
          host,
        )
      ).status,
    ).toBe('SUCCESS');
  });

  it('gives a quote for a stay that starts and ends on the days the listing takes', async () => {
    // 7 November 2026 is a Saturday and 9 November a Monday.
    expect((await quote(traveller, loft, '2026-11-07', '2026-11-09')).status).toBe('SUCCESS');
  });

  it('refuses a quote for a stay that starts on a day the listing does not take', async () => {
    // 8 November 2026 is a Sunday.
    expect((await quote(traveller, loft, '2026-11-08', '2026-11-10')).status).toBe('ERROR');
  });

  it('refuses a quote for a stay that ends on a day the listing does not take', async () => {
    // 10 November 2026 is a Tuesday.
    expect((await quote(traveller, loft, '2026-11-07', '2026-11-10')).status).toBe('ERROR');
  });

  it('does not find the listing for dates whose start or end the listing does not take, and finds it for dates it does', async () => {
    expect(await foundIn('city=Lisbon&guests=2&checkIn=2026-11-08&checkOut=2026-11-10')).not.toContain(loft);
    expect(await foundIn('city=Lisbon&guests=2&checkIn=2026-11-07&checkOut=2026-11-10')).not.toContain(loft);
    expect(await foundIn('city=Lisbon&guests=2&checkIn=2026-11-07&checkOut=2026-11-09')).toContain(loft);
  });
});
