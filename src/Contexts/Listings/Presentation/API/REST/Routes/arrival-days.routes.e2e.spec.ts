import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * The arrival days over HTTP: a host sets the days of the week a stay may start on and end on, anyone who sees the
 * listing reads them in the order monday … sunday, and only its host may set them, each list non-empty and of day names
 * (ADR 22).
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-arrival-days-')), 'openstay.sqlite');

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

const EVERY_DAY = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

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

describe('arrival days', () => {
  let host: string;
  let stranger: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith('dina.arrival@example.org', ['host']);
    stranger = await accountWith('eli.arrival@example.org', ['host']);
    const done = await command('POST', '/listings', LOFT, host);
    loft = done.result as string;
  });

  it('is every day, for a check-in and for a check-out, until the host sets them', async () => {
    expect((await readListing(loft, host)).arrivalDays).toEqual({ checkInDays: EVERY_DAY, checkOutDays: EVERY_DAY });
  });

  it('is set by the host, and the listing reads it in the order monday … sunday', async () => {
    const done = await command(
      'PUT',
      `/listings/${loft}/arrival-days`,
      { checkInDays: ['sunday', 'saturday'], checkOutDays: ['monday'] },
      host,
    );
    expect(done.status).toBe('SUCCESS');
    expect((await readListing(loft, host)).arrivalDays).toEqual({
      checkInDays: ['saturday', 'sunday'],
      checkOutDays: ['monday'],
    });
  });

  it('is refused to anyone but the host, and leaves the listing as it was', async () => {
    const done = await command(
      'PUT',
      `/listings/${loft}/arrival-days`,
      { checkInDays: EVERY_DAY, checkOutDays: EVERY_DAY },
      stranger,
    );
    expect(done.status).toBe('ERROR');
    expect((await readListing(loft, host)).arrivalDays).toEqual({
      checkInDays: ['saturday', 'sunday'],
      checkOutDays: ['monday'],
    });
  });

  it('is refused as the operation’s error for an empty list or a name that is no day, and leaves the listing as it was', async () => {
    for (const body of [
      { checkInDays: [], checkOutDays: EVERY_DAY },
      { checkInDays: EVERY_DAY, checkOutDays: [] },
      { checkInDays: ['weekend'], checkOutDays: EVERY_DAY },
      { checkInDays: EVERY_DAY, checkOutDays: ['Monday'] },
    ]) {
      expect((await command('PUT', `/listings/${loft}/arrival-days`, body, host)).status).toBe('ERROR');
    }
    expect((await readListing(loft, host)).arrivalDays).toEqual({
      checkInDays: ['saturday', 'sunday'],
      checkOutDays: ['monday'],
    });
  });

  it('is refused by the transport when a list is missing', async () => {
    const response = await call('PUT', `/listings/${loft}/arrival-days`, { checkInDays: EVERY_DAY }, host);
    expect(response.status).toBe(400);
  });
});
