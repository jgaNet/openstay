import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * Listings over HTTP, as a client speaks it: every change is answered 202 and read at /v1/operations, and a
 * read is answered at once. Accounts provide the hosts and the travellers, through their own routes.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-listings-')), 'openstay.sqlite');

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

/**
 * Reads an operation until it has an outcome: a change is answered before its handler has finished. An operation
 * someone started is followed by that same caller, so the token that sent the change reads it.
 */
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

/** Signs an account up with these roles, and answers its token. */
async function accountWith(email: string, roles: string[]): Promise<string> {
  const done = await command('POST', '/accounts', { email, password: 'correct horse', roles });
  expect(done.status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  return token;
}

async function draftListing(token: string, changes: Record<string, unknown> = {}) {
  const done = await command('POST', '/listings', { ...LOFT, ...changes }, token);
  expect(done.status).toBe('SUCCESS');
  return done.result as string;
}

async function read(id: string, token?: string) {
  return call('GET', `/listings/${id}`, undefined, token);
}

function expectRefused(done: { status: string; error: { type: string } }, type: string) {
  expect(done.status).toBe('ERROR');
  expect(done.error.type).toBe(type);
}

describe('listings', () => {
  it('lets a host draft a listing, answered with its id, and reads it as a draft', async () => {
    const host = await accountWith('ada.host@example.org', ['host']);
    const id = await draftListing(host);

    const response = await read(id, host);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      id,
      hostId: expect.any(String),
      ...LOFT,
      organisationId: null,
      minNights: 1,
      maxNights: 365,
      touristTax: 0,
      amenities: [],
      houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      discounts: { weeklyPercent: 0, monthlyPercent: 0 },
      bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
      arrivalDays: {
        checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
        checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
      },
      status: 'draft',
      bookingMode: 'instant',
      location: null,
    });
  });

  it('refuses a draft from an account that is not a host, and from no account at all', async () => {
    const traveller = await accountWith('ben.traveller@example.org', ['traveller']);

    expectRefused(await command('POST', '/listings', LOFT, traveller), 'NotAHost');
    expectRefused(await command('POST', '/listings', LOFT), 'NotAllowed');
  });

  it('refuses each field that is not allowed, from the domain, behind the 202', async () => {
    const host = await accountWith('cam.host@example.org', ['host']);

    const refusals = await Promise.all([
      command('POST', '/listings', { ...LOFT, title: '    ' }, host),
      command('POST', '/listings', { ...LOFT, title: 'x'.repeat(101) }, host),
      command('POST', '/listings', { ...LOFT, city: '  ' }, host),
      command('POST', '/listings', { ...LOFT, capacity: 17 }, host),
      command('POST', '/listings', { ...LOFT, nightlyPrice: 99 }, host),
      command('POST', '/listings', { ...LOFT, cleaningFee: -1 }, host),
      command('POST', '/listings', { ...LOFT, cancellationPolicy: 'lenient' }, host),
    ]);

    expect(refusals.map(done => done.error?.type)).toEqual([
      'InvalidTitle',
      'InvalidTitle',
      'BlankCity',
      'InvalidCapacity',
      'InvalidNightlyPrice',
      'InvalidCleaningFee',
      'UnknownCancellationPolicy',
    ]);
  });

  it('answers 400 for a body of the wrong shape, before the domain sees it', async () => {
    const host = await accountWith('dan.host@example.org', ['host']);

    expect((await call('POST', '/listings', { ...LOFT, capacity: '4' }, host)).status).toBe(400);
    expect((await call('POST', '/listings', { ...LOFT, cancellationPolicy: undefined }, host)).status).toBe(400);
  });

  it('shows a draft to its host alone: anyone else, signed in or not, finds nothing', async () => {
    const host = await accountWith('eve.host@example.org', ['host']);
    const stranger = await accountWith('fay.traveller@example.org', ['traveller']);
    const id = await draftListing(host);

    expect((await read(id, host)).status).toBe(200);
    expect((await read(id, stranger)).status).toBe(404);
    expect((await read(id)).status).toBe(404);
  });

  it('lets only its host replace the description, and says a stranger cannot see what it is about', async () => {
    const host = await accountWith('gia.host@example.org', ['host']);
    const stranger = await accountWith('hal.host@example.org', ['host']);
    const id = await draftListing(host);

    expectRefused(await command('PUT', `/listings/${id}`, { ...LOFT, title: 'Mine now' }, stranger), 'NotFound');

    const replaced = await command('PUT', `/listings/${id}`, { ...LOFT, nightlyPrice: 15000 }, host);
    expect(replaced.status).toBe('SUCCESS');
    expect(await (await read(id, host)).json()).toMatchObject({ nightlyPrice: 15000, status: 'draft' });
  });

  it('publishes a draft, suspends it, and publishes it again; a published listing is seen by anyone', async () => {
    const host = await accountWith('ines.host@example.org', ['host']);
    const id = await draftListing(host);

    expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');
    expect(await (await read(id)).json()).toMatchObject({ status: 'published' });

    expectRefused(await command('POST', `/listings/${id}/publish`, undefined, host), 'ListingAlreadyPublished');

    expect((await command('POST', `/listings/${id}/suspend`, undefined, host)).status).toBe('SUCCESS');
    expect((await read(id)).status).toBe(404);
    expect((await read(id, host)).status).toBe(200);
    expectRefused(await command('POST', `/listings/${id}/suspend`, undefined, host), 'ListingNotPublished');

    expect((await command('POST', `/listings/${id}/publish`, undefined, host)).status).toBe('SUCCESS');
    expect(await (await read(id)).json()).toMatchObject({ status: 'published' });
  });

  it('refuses a stranger to change a listing anyone can see, and says it is not theirs', async () => {
    const host = await accountWith('jo.host@example.org', ['host']);
    const stranger = await accountWith('kim.host@example.org', ['host']);
    const id = await draftListing(host);
    await command('POST', `/listings/${id}/publish`, undefined, host);

    expectRefused(await command('POST', `/listings/${id}/suspend`, undefined, stranger), 'NotTheHost');
    expectRefused(await command('PUT', `/listings/${id}`, { ...LOFT }, stranger), 'NotTheHost');
  });

  it('archives a listing from any state, and then it changes no more', async () => {
    const host = await accountWith('lou.host@example.org', ['host']);
    const id = await draftListing(host);
    await command('POST', `/listings/${id}/publish`, undefined, host);

    expect((await command('POST', `/listings/${id}/archive`, undefined, host)).status).toBe('SUCCESS');
    expect((await read(id)).status).toBe(404);
    expect(await (await read(id, host)).json()).toMatchObject({ status: 'archived' });

    expectRefused(await command('POST', `/listings/${id}/publish`, undefined, host), 'ListingArchived');
    expectRefused(await command('POST', `/listings/${id}/suspend`, undefined, host), 'ListingArchived');
    expectRefused(await command('PUT', `/listings/${id}`, LOFT, host), 'ListingArchived');
    expectRefused(await command('POST', `/listings/${id}/archive`, undefined, host), 'ListingArchived');
  });

  it('refuses to suspend a draft', async () => {
    const host = await accountWith('mo.host@example.org', ['host']);
    const id = await draftListing(host);

    expectRefused(await command('POST', `/listings/${id}/suspend`, undefined, host), 'ListingNotPublished');
  });

  it("lists a host's own listings, whatever their state, the most recently created first", async () => {
    const host = await accountWith('ned.host@example.org', ['host']);
    const other = await accountWith('ola.host@example.org', ['host']);
    const first = await draftListing(host, { title: 'First' });
    const second = await draftListing(host, { title: 'Second' });
    await draftListing(other, { title: 'Not mine' });
    await command('POST', `/listings/${first}/publish`, undefined, host);

    const response = await call('GET', '/listings/mine', undefined, host);
    const mine = await response.json();

    expect(response.status).toBe(200);
    expect(mine.map((listing: { id: string }) => listing.id)).toEqual([second, first]);
    expect(mine.map((listing: { status: string }) => listing.status)).toEqual(['draft', 'published']);
  });

  it('answers 401 for the listings of no one, and an empty list for a host with none', async () => {
    const newcomer = await accountWith('pat.host@example.org', ['host']);

    expect((await call('GET', '/listings/mine')).status).toBe(401);
    const response = await call('GET', '/listings/mine', undefined, newcomer);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });
});

describe('stay limits', () => {
  it('takes any stay from 1 to 365 nights until its host sets them, and shows them on the listing', async () => {
    const host = await accountWith('eva.limits@example.org', ['host']);
    const id = await draftListing(host);

    const body = await (await read(id, host)).json();
    expect([body.minNights, body.maxNights]).toEqual([1, 365]);
  });

  it('lets its host set the shortest and the longest stay, and shows what it set', async () => {
    const host = await accountWith('fay.limits@example.org', ['host']);
    const id = await draftListing(host);

    const done = await command('PUT', `/listings/${id}/stay-limits`, { minNights: 2, maxNights: 14 }, host);
    expect(done.status).toBe('SUCCESS');

    const body = await (await read(id, host)).json();
    expect([body.minNights, body.maxNights]).toEqual([2, 14]);
  });

  it('refuses the limits the domain does not allow, behind the 202, and keeps the ones it had', async () => {
    const host = await accountWith('gus.limits@example.org', ['host']);
    const id = await draftListing(host);

    const refusals = await Promise.all([
      command('PUT', `/listings/${id}/stay-limits`, { minNights: 0, maxNights: 10 }, host),
      command('PUT', `/listings/${id}/stay-limits`, { minNights: 1, maxNights: 366 }, host),
      command('PUT', `/listings/${id}/stay-limits`, { minNights: 5, maxNights: 3 }, host),
    ]);
    expect(refusals.map(done => done.error?.type)).toEqual([
      'InvalidMinNights',
      'InvalidMaxNights',
      'MinNightsAboveMax',
    ]);

    const body = await (await read(id, host)).json();
    expect([body.minNights, body.maxNights]).toEqual([1, 365]);
  });

  it('answers 400 for limits of the wrong shape, before the domain sees them', async () => {
    const host = await accountWith('hal.limits@example.org', ['host']);
    const id = await draftListing(host);

    expect((await call('PUT', `/listings/${id}/stay-limits`, { minNights: '2', maxNights: 14 }, host)).status).toBe(
      400,
    );
    expect((await call('PUT', `/listings/${id}/stay-limits`, { minNights: 2 }, host)).status).toBe(400);
  });

  it('refuses a stranger to set the limits of a listing anyone can see, and of a draft they cannot see', async () => {
    const host = await accountWith('ida.limits@example.org', ['host']);
    const stranger = await accountWith('jon.limits@example.org', ['host']);
    const published = await draftListing(host);
    await command('POST', `/listings/${published}/publish`, undefined, host);
    const draft = await draftListing(host, { title: 'Hidden' });

    const onPublished = await command(
      'PUT',
      `/listings/${published}/stay-limits`,
      { minNights: 2, maxNights: 9 },
      stranger,
    );
    expect(onPublished.error?.type).toBe('NotTheHost');

    const onDraft = await command('PUT', `/listings/${draft}/stay-limits`, { minNights: 2, maxNights: 9 }, stranger);
    expect(onDraft.error?.type).toBe('NotFound');
  });

  it('refuses the limits of an archived listing, which changes no more', async () => {
    const host = await accountWith('kim.limits@example.org', ['host']);
    const id = await draftListing(host);
    await command('POST', `/listings/${id}/archive`, undefined, host);

    const done = await command('PUT', `/listings/${id}/stay-limits`, { minNights: 2, maxNights: 9 }, host);
    expect(done.error?.type).toBe('ListingArchived');
  });
});
