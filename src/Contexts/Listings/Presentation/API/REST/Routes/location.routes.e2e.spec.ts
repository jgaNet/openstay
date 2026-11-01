import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * A listing on the map, as a host places it over HTTP: the place is read back on the listing, is refused behind the
 * 202 when the domain does not allow it, and is answered 400 when it is not a number of degrees (ADR 18).
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-location-')), 'openstay.sqlite');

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

async function draftListing(token: string, changes: Record<string, unknown> = {}): Promise<string> {
  const done = await command('POST', '/listings', { ...LOFT, ...changes }, token);
  expect(done.status).toBe('SUCCESS');
  return done.result as string;
}

async function read(id: string, token?: string) {
  return call('GET', `/listings/${id}`, undefined, token);
}

describe('a listing on the map', () => {
  it('has no location until its host places it', async () => {
    const host = await accountWith('ana.map@example.org', ['host']);
    const id = await draftListing(host);

    const body = await (await read(id, host)).json();
    expect(body.location).toBeNull();
  });

  it('is placed by its host, and read back on the listing', async () => {
    const host = await accountWith('bea.map@example.org', ['host']);
    const id = await draftListing(host);

    const done = await command('PUT', `/listings/${id}/location`, { latitude: 38.72, longitude: -9.14 }, host);
    expect(done.status).toBe('SUCCESS');

    const body = await (await read(id, host)).json();
    expect(body.location).toEqual({ latitude: 38.72, longitude: -9.14 });
  });

  it('keeps a later placing in place of the earlier one', async () => {
    const host = await accountWith('cai.map@example.org', ['host']);
    const id = await draftListing(host);

    await command('PUT', `/listings/${id}/location`, { latitude: 38.72, longitude: -9.14 }, host);
    await command('PUT', `/listings/${id}/location`, { latitude: -33.9, longitude: 151.2 }, host);

    const body = await (await read(id, host)).json();
    expect(body.location).toEqual({ latitude: -33.9, longitude: 151.2 });
  });

  it('refuses a place the domain does not allow, behind the 202, and keeps the one it had', async () => {
    const host = await accountWith('dan.map@example.org', ['host']);
    const id = await draftListing(host);
    await command('PUT', `/listings/${id}/location`, { latitude: 38.72, longitude: -9.14 }, host);

    const refusals = await Promise.all([
      command('PUT', `/listings/${id}/location`, { latitude: 90.5, longitude: 0 }, host),
      command('PUT', `/listings/${id}/location`, { latitude: 0, longitude: 180.5 }, host),
    ]);
    expect(refusals.map(done => done.error?.type)).toEqual(['InvalidLatitude', 'InvalidLongitude']);

    const body = await (await read(id, host)).json();
    expect(body.location).toEqual({ latitude: 38.72, longitude: -9.14 });
  });

  it('answers 400 for a place of the wrong shape, before the domain sees it', async () => {
    const host = await accountWith('eva.map@example.org', ['host']);
    const id = await draftListing(host);

    expect((await call('PUT', `/listings/${id}/location`, { latitude: '38.72', longitude: -9.14 }, host)).status).toBe(
      400,
    );
    expect((await call('PUT', `/listings/${id}/location`, { latitude: 38.72 }, host)).status).toBe(400);
  });

  it('refuses a stranger to place a published listing, and a draft they cannot see', async () => {
    const host = await accountWith('fia.map@example.org', ['host']);
    const stranger = await accountWith('gil.map@example.org', ['host']);
    const published = await draftListing(host);
    await command('POST', `/listings/${published}/publish`, undefined, host);
    const draft = await draftListing(host, { title: 'Hidden' });

    const onPublished = await command(
      'PUT',
      `/listings/${published}/location`,
      { latitude: 38.72, longitude: -9.14 },
      stranger,
    );
    expect(onPublished.error?.type).toBe('NotTheHost');

    const onDraft = await command(
      'PUT',
      `/listings/${draft}/location`,
      { latitude: 38.72, longitude: -9.14 },
      stranger,
    );
    expect(onDraft.error?.type).toBe('NotFound');
  });

  it('refuses the place of an archived listing, which changes no more', async () => {
    const host = await accountWith('hal.map@example.org', ['host']);
    const id = await draftListing(host);
    await command('POST', `/listings/${id}/archive`, undefined, host);

    const done = await command('PUT', `/listings/${id}/location`, { latitude: 38.72, longitude: -9.14 }, host);
    expect(done.error?.type).toBe('ListingArchived');
  });
});
