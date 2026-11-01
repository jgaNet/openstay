import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * The booking window over HTTP: a host sets how many days of notice a stay needs and how far ahead it may start, anyone
 * who sees the listing reads them, and only its host may set them, within the ranges and with the notice not above the
 * advance (ADR 21).
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-booking-window-')), 'openstay.sqlite');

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

describe('booking window', () => {
  let host: string;
  let stranger: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith('dina.window@example.org', ['host']);
    stranger = await accountWith('eli.window@example.org', ['host']);
    const done = await command('POST', '/listings', LOFT, host);
    loft = done.result as string;
  });

  it('is no notice and a year ahead until the host sets it, and the listing says so', async () => {
    expect((await readListing(loft, host)).bookingWindow).toEqual({ minNoticeDays: 0, maxAdvanceDays: 365 });
  });

  it('is set by the host, and the listing reads it as it was set', async () => {
    const done = await command(
      'PUT',
      `/listings/${loft}/booking-window`,
      { minNoticeDays: 2, maxAdvanceDays: 90 },
      host,
    );
    expect(done.status).toBe('SUCCESS');
    expect((await readListing(loft, host)).bookingWindow).toEqual({ minNoticeDays: 2, maxAdvanceDays: 90 });
  });

  it('is refused to anyone but the host, and leaves the listing as it was', async () => {
    const done = await command(
      'PUT',
      `/listings/${loft}/booking-window`,
      { minNoticeDays: 0, maxAdvanceDays: 1 },
      stranger,
    );
    expect(done.status).toBe('ERROR');
    expect((await readListing(loft, host)).bookingWindow).toEqual({ minNoticeDays: 2, maxAdvanceDays: 90 });
  });

  it('is refused outside its ranges, or with a notice above the advance, as the operation’s error', async () => {
    for (const body of [
      { minNoticeDays: 31, maxAdvanceDays: 90 },
      { minNoticeDays: -1, maxAdvanceDays: 90 },
      { minNoticeDays: 0, maxAdvanceDays: 731 },
      { minNoticeDays: 0, maxAdvanceDays: 0 },
      { minNoticeDays: 10, maxAdvanceDays: 9 },
    ]) {
      expect((await command('PUT', `/listings/${loft}/booking-window`, body, host)).status).toBe('ERROR');
    }
    expect((await readListing(loft, host)).bookingWindow).toEqual({ minNoticeDays: 2, maxAdvanceDays: 90 });
  });

  it('is refused by the transport when a day is missing', async () => {
    const response = await call('PUT', `/listings/${loft}/booking-window`, { minNoticeDays: 2 }, host);
    expect(response.status).toBe(400);
  });
});
