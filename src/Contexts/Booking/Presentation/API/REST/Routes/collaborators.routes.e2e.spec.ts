import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * Collaborators in the calendar, over HTTP: a manager of an organisation blocks and frees the nights of its listing as its host
 * does; a viewer reads the calendar and changes nothing; anyone else sees a draft of the organisation as not found (ADR 28).
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-collaborators-')), 'openstay.sqlite');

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

/** Reads an operation until it has an outcome, as the caller that sent the change. */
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

async function createOrganisation(token: string, name: string): Promise<string> {
  const done = await command('POST', '/organisations', { name }, token);
  expect(done.status).toBe('SUCCESS');
  return done.result.id as string;
}

async function draftListing(token: string): Promise<string> {
  const done = await command('POST', '/listings', LOFT, token);
  expect(done.status).toBe('SUCCESS');
  return done.result as string;
}

function expectRefused(done: { status: string; error: { type: string } }, type: string) {
  expect(done.status).toBe('ERROR');
  expect(done.error.type).toBe(type);
}

describe('collaborators in the calendar', () => {
  it("lets a manager block and free the nights of its organisation's listing, and a viewer only read them", async () => {
    const owner = await accountWith('calendar.owner@example.org', ['host']);
    const manager = await accountWith('calendar.manager@example.org', ['host']);
    const viewer = await accountWith('calendar.viewer@example.org', ['traveller']);
    const stranger = await accountWith('calendar.stranger@example.org', ['traveller']);
    const organisation = await createOrganisation(owner, 'Calendar Stays');
    const members = `/organisations/${organisation}/members`;
    await command('POST', members, { email: 'calendar.manager@example.org', role: 'manager' }, owner);
    await command('POST', members, { email: 'calendar.viewer@example.org', role: 'viewer' }, owner);

    const listing = await draftListing(owner);
    const moved = await command(
      'POST',
      `/listings/${listing}/move-to-organisation`,
      { organisationId: organisation },
      owner,
    );
    expect(moved.status).toBe('SUCCESS');

    const range = { from: '2030-07-01', to: '2030-07-03' };
    const calendar = `/listings/${listing}/calendar?from=2030-07-01&to=2030-07-03`;

    // The members read the calendar of a draft; a stranger is told it is not found.
    expect((await call('GET', calendar, undefined, viewer)).status).toBe(200);
    expect((await call('GET', calendar, undefined, stranger)).status).toBe(404);

    // A viewer blocks nothing; a manager blocks the nights, as the host would.
    expectRefused(await command('POST', `/listings/${listing}/block`, range, viewer), 'NotTheHostOfListing');
    expect((await command('POST', `/listings/${listing}/block`, range, manager)).status).toBe('SUCCESS');
    const blocked = await (await call('GET', calendar, undefined, viewer)).json();
    expect(blocked[0].available).toBe(false);

    expect((await command('POST', `/listings/${listing}/unblock`, range, manager)).status).toBe('SUCCESS');
    const freed = await (await call('GET', calendar, undefined, viewer)).json();
    expect(freed[0].available).toBe(true);
  });
});
