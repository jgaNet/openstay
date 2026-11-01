import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * Discounts over HTTP: a host sets a weekly and a monthly percentage, anyone who sees the listing reads them, and only its
 * host may set them, within 0 to 50 whole percent (ADR 20).
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-discounts-')), 'openstay.sqlite');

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

const readListing = async (id: string, token?: string) =>
  (await call('GET', `/listings/${id}`, undefined, token)).json();

describe('discounts', () => {
  let host: string;
  let stranger: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith('dina.host@example.org', ['host']);
    stranger = await accountWith('eli.host@example.org', ['host']);
    const done = await command('POST', '/listings', LOFT, host);
    loft = done.result as string;
  });

  it('are none until the host sets them, and the listing says so', async () => {
    expect((await readListing(loft, host)).discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 0 });
  });

  it('are set by the host, and the listing reads them as they were set', async () => {
    const done = await command('PUT', `/listings/${loft}/discounts`, { weeklyPercent: 10, monthlyPercent: 25 }, host);
    expect(done.status).toBe('SUCCESS');
    expect((await readListing(loft, host)).discounts).toEqual({ weeklyPercent: 10, monthlyPercent: 25 });
  });

  it('are refused to anyone but the host, and leave the listing as it was', async () => {
    const done = await command(
      'PUT',
      `/listings/${loft}/discounts`,
      { weeklyPercent: 50, monthlyPercent: 50 },
      stranger,
    );
    expect(done.status).toBe('ERROR');
    expect((await readListing(loft, host)).discounts).toEqual({ weeklyPercent: 10, monthlyPercent: 25 });
  });

  it('are refused outside 0 to 50 whole percent, as the operation’s error', async () => {
    for (const body of [
      { weeklyPercent: 51, monthlyPercent: 0 },
      { weeklyPercent: 0, monthlyPercent: -1 },
      { weeklyPercent: 2.5, monthlyPercent: 0 },
    ]) {
      expect((await command('PUT', `/listings/${loft}/discounts`, body, host)).status).toBe('ERROR');
    }
    expect((await readListing(loft, host)).discounts).toEqual({ weeklyPercent: 10, monthlyPercent: 25 });
  });

  it('are refused by the transport when a percentage is missing', async () => {
    const response = await call('PUT', `/listings/${loft}/discounts`, { weeklyPercent: 10 }, host);
    expect(response.status).toBe(400);
  });
});
