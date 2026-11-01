import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * The search over HTTP, as a traveller speaks it: hosts list and publish listings through their own routes, and a
 * search answers at once with the published listings that take the guests, in the stated order.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-search-')), 'openstay.sqlite');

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

async function hostToken(email: string): Promise<string> {
  const done = await command('POST', '/accounts', { email, password: 'correct horse', roles: ['host'] });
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

async function search(query: string) {
  return call('GET', `/listings?${query}`);
}

describe('search', () => {
  let host: string;
  let cheap: string;
  let dear: string;
  let small: string;
  let draft: string;

  beforeAll(async () => {
    host = await hostToken('sol.host@example.org');
    dear = await listing(host, { title: 'Dear', nightlyPrice: 20000 });
    cheap = await listing(host, { title: 'Cheap', nightlyPrice: 9000 });
    small = await listing(host, { title: 'Studio', capacity: 1, nightlyPrice: 9000 });
    draft = await listing(host, { title: 'Draft' }, false);
    await listing(host, { title: 'Porto one', city: 'Porto' });
  });

  it('finds the published listings of a city, whatever its case, in the stated order', async () => {
    const response = await search('city=LISBON');
    expect(response.status).toBe(200);
    const found = (await response.json()) as { id: string }[];
    expect(found.map(item => item.id)).toEqual([cheap, small, dear]);
  });

  it('answers the terms of each listing in the shape the API states', async () => {
    const [first] = (await (await search('city=Lisbon&guests=2')).json()) as Record<string, unknown>[];
    expect(first).toEqual({
      id: cheap,
      hostId: expect.any(String),
      title: 'Cheap',
      city: 'Lisbon',
      capacity: 4,
      nightlyPrice: 9000,
      cleaningFee: 3000,
      cancellationPolicy: 'moderate',
      status: 'published',
    });
  });

  it('finds only the listings that take the guests, one guest when none are named', async () => {
    const four = (await (await search('city=Lisbon&guests=4')).json()) as { id: string }[];
    expect(four.map(item => item.id)).toEqual([cheap, dear]);

    const one = (await (await search('city=Lisbon')).json()) as { id: string }[];
    expect(one.map(item => item.id)).toEqual([cheap, small, dear]);
  });

  it('never finds a draft, nor a listing in another city', async () => {
    const found = (await (await search('city=Lisbon')).json()) as { id: string }[];
    expect(found.map(item => item.id)).not.toContain(draft);
  });

  it('finds the listings of a stay that its calendars allow, with the dates given', async () => {
    const response = await search('city=Lisbon&checkIn=2026-07-01&checkOut=2026-07-04&guests=2');
    expect(response.status).toBe(200);
    expect(((await response.json()) as { id: string }[]).map(item => item.id)).toEqual([cheap, dear]);
  });

  it('orders the listings of one price by the time they were published, then by id', async () => {
    const later = await listing(host, { title: 'Later', nightlyPrice: 9000 });
    const found = (await (await search('city=Lisbon')).json()) as { id: string }[];
    expect(found.map(item => item.id)).toEqual([cheap, small, later, dear]);
  });

  it.each([
    ['no city', 'guests=2'],
    ['a check-in without a check-out', 'city=Lisbon&checkIn=2026-07-01'],
    ['a check-out without a check-in', 'city=Lisbon&checkOut=2026-07-03'],
    ['a check-out on the check-in', 'city=Lisbon&checkIn=2026-07-01&checkOut=2026-07-01'],
    ['a check-out before the check-in', 'city=Lisbon&checkIn=2026-07-05&checkOut=2026-07-01'],
    ['guests below 1', 'city=Lisbon&guests=0'],
  ])('answers 400 to %s', async (_, query) => {
    expect((await search(query)).status).toBe(400);
  });
});

describe('search filters', () => {
  const RULES = { smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };
  let modest: string;
  let rich: string;
  let dear: string;

  beforeAll(async () => {
    const host = await hostToken('filters.host@example.org');
    // Each listing is in Faro, so these searches see nothing of the listings the other searches made.
    modest = await listing(host, { title: 'Modest', city: 'Faro', nightlyPrice: 5000 });
    expect((await command('PUT', `/listings/${modest}/amenities`, { amenities: ['wifi'] }, host)).status).toBe(
      'SUCCESS',
    );
    expect((await command('PUT', `/listings/${modest}/house-rules`, { ...RULES, pets: false }, host)).status).toBe(
      'SUCCESS',
    );

    rich = await listing(host, { title: 'Rich', city: 'Faro', nightlyPrice: 9000 });
    expect((await command('PUT', `/listings/${rich}/amenities`, { amenities: ['pool', 'wifi'] }, host)).status).toBe(
      'SUCCESS',
    );
    expect((await command('PUT', `/listings/${rich}/house-rules`, { ...RULES, pets: true }, host)).status).toBe(
      'SUCCESS',
    );

    dear = await listing(host, { title: 'Dear', city: 'Faro', nightlyPrice: 20000 });
    expect(
      (await command('PUT', `/listings/${dear}/amenities`, { amenities: ['wifi', 'pool', 'kitchen'] }, host)).status,
    ).toBe('SUCCESS');
    expect((await command('PUT', `/listings/${dear}/house-rules`, { ...RULES, pets: true }, host)).status).toBe(
      'SUCCESS',
    );
  });

  const ids = async (query: string) => {
    const response = await search(`city=Faro&${query}`);
    expect(response.status).toBe(200);
    return ((await response.json()) as { id: string }[]).map(item => item.id);
  };

  it('finds the listings whose nightly price is at most the highest price, in cents', async () => {
    expect(await ids('maxPrice=10000')).toEqual([modest, rich]);
    expect(await ids('maxPrice=4999')).toEqual([]);
    expect(await ids('maxPrice=0')).toEqual([]);
  });

  it('takes no maximum when the highest price is empty or not given', async () => {
    expect(await ids('maxPrice=')).toEqual([modest, rich, dear]);
    expect(await ids('')).toEqual([modest, rich, dear]);
  });

  it('finds only the listings that have every amenity named, in the order of the search without filters', async () => {
    expect(await ids('amenities=wifi')).toEqual([modest, rich, dear]);
    expect(await ids('amenities=wifi,pool')).toEqual([rich, dear]);
    expect(await ids('amenities=pool,wifi')).toEqual([rich, dear]);
    expect(await ids('amenities=wifi,pool,kitchen')).toEqual([dear]);
  });

  it('takes no amenity when the list is empty or not given', async () => {
    expect(await ids('amenities=')).toEqual([modest, rich, dear]);
  });

  it('finds the listings that allow pets only when pets is true', async () => {
    expect(await ids('pets=true')).toEqual([rich, dear]);
    expect(await ids('pets=false')).toEqual([modest, rich, dear]);
    expect(await ids('')).toEqual([modest, rich, dear]);
  });

  it('applies the filters together', async () => {
    expect(await ids('maxPrice=10000&amenities=wifi&pets=true')).toEqual([rich]);
    expect(await ids('maxPrice=15000&amenities=pool&pets=false')).toEqual([rich]);
  });

  it.each([
    ['a highest price below 0', 'maxPrice=-1'],
    ['a highest price that is not a number', 'maxPrice=cheap'],
    ['a highest price that is not whole cents', 'maxPrice=12.5'],
    ['an amenity outside the list', 'amenities=wifi,jacuzzi'],
    ['pets that is not true or false', 'pets=yes'],
  ])('answers 400 to %s', async (_, filter) => {
    expect((await search(`city=Faro&${filter}`)).status).toBe(400);
  });
});
