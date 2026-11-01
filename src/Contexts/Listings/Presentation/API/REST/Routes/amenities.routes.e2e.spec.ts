import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * Amenities and house rules over HTTP, as a host and a traveller speak them: a listing has none until its host declares
 * them, a declaration replaces the whole set, a refusal is the operation's ERROR, and an archived listing changes no more.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-amenities-')), 'openstay.sqlite');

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

const DEFAULT_RULES = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };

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

/** Reads an operation until it has an outcome, followed by the caller that sent the change. */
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

async function draftListing(token: string): Promise<string> {
  const done = await command('POST', '/listings', LOFT, token);
  expect(done.status).toBe('SUCCESS');
  return done.result as string;
}

const read = (id: string, token?: string) => call('GET', `/listings/${id}`, undefined, token);

describe('amenities', () => {
  let host: string;
  let other: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith('mara.host@example.org', ['host']);
    other = await accountWith('ines.host@example.org', ['host']);
    loft = await draftListing(host);
  });

  it('has none until its host declares them', async () => {
    expect((await (await read(loft, host)).json()).amenities).toEqual([]);
  });

  it('declares the whole set, read back in the order of the list', async () => {
    const done = await command(
      'PUT',
      `/listings/${loft}/amenities`,
      { amenities: ['pool', 'wifi', 'air-conditioning'] },
      host,
    );
    expect(done.status).toBe('SUCCESS');
    expect((await (await read(loft, host)).json()).amenities).toEqual(['wifi', 'air-conditioning', 'pool']);
  });

  it('replaces the whole set with the one it is given', async () => {
    expect((await command('PUT', `/listings/${loft}/amenities`, { amenities: ['heating'] }, host)).status).toBe(
      'SUCCESS',
    );
    expect((await (await read(loft, host)).json()).amenities).toEqual(['heating']);
  });

  it('refuses an amenity outside the list, or one named twice, and keeps the set it had', async () => {
    expect((await command('PUT', `/listings/${loft}/amenities`, { amenities: ['jacuzzi'] }, host)).status).toBe(
      'ERROR',
    );
    expect((await command('PUT', `/listings/${loft}/amenities`, { amenities: ['wifi', 'wifi'] }, host)).status).toBe(
      'ERROR',
    );
    expect((await (await read(loft, host)).json()).amenities).toEqual(['heating']);
  });

  it('refuses a body that is not a list of names with a 400, before any rule is asked', async () => {
    expect((await call('PUT', `/listings/${loft}/amenities`, { amenities: 'wifi' }, host)).status).toBe(400);
  });

  it('is declared by its host only', async () => {
    expect((await command('PUT', `/listings/${loft}/amenities`, { amenities: ['wifi'] }, other)).status).toBe('ERROR');
    expect((await (await read(loft, host)).json()).amenities).toEqual(['heating']);
  });
});

describe('house rules', () => {
  let host: string;
  let other: string;
  let loft: string;
  const ALLOWED = { pets: true, smoking: false, events: true, checkInFrom: '16:30', checkOutBefore: '10:00' };

  beforeAll(async () => {
    host = await accountWith('rui.host@example.org', ['host']);
    other = await accountWith('lia.host@example.org', ['host']);
    loft = await draftListing(host);
  });

  it('are the defaults until the host declares them', async () => {
    expect((await (await read(loft, host)).json()).houseRules).toEqual(DEFAULT_RULES);
  });

  it('are declared whole, and read back', async () => {
    expect((await command('PUT', `/listings/${loft}/house-rules`, ALLOWED, host)).status).toBe('SUCCESS');
    expect((await (await read(loft, host)).json()).houseRules).toEqual(ALLOWED);
  });

  it('refuse a time that is not one, and keep the rules they had', async () => {
    expect(
      (await command('PUT', `/listings/${loft}/house-rules`, { ...ALLOWED, checkInFrom: '25:00' }, host)).status,
    ).toBe('ERROR');
    expect(
      (await command('PUT', `/listings/${loft}/house-rules`, { ...ALLOWED, checkOutBefore: 'noon' }, host)).status,
    ).toBe('ERROR');
    expect((await (await read(loft, host)).json()).houseRules).toEqual(ALLOWED);
  });

  it('refuse a flag that is not a boolean with a 400', async () => {
    expect((await call('PUT', `/listings/${loft}/house-rules`, { ...ALLOWED, pets: 'yes' }, host)).status).toBe(400);
  });

  it('are declared by its host only', async () => {
    expect((await command('PUT', `/listings/${loft}/house-rules`, DEFAULT_RULES, other)).status).toBe('ERROR');
  });

  it('change nothing once the listing is archived', async () => {
    expect((await command('POST', `/listings/${loft}/archive`, undefined, host)).status).toBe('SUCCESS');
    expect((await command('PUT', `/listings/${loft}/house-rules`, DEFAULT_RULES, host)).status).toBe('ERROR');
    expect((await command('PUT', `/listings/${loft}/amenities`, { amenities: ['pool'] }, host)).status).toBe('ERROR');
    expect((await (await read(loft, host)).json()).houseRules).toEqual(ALLOWED);
  });
});
