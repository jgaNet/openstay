import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * The calendar over HTTP, as a host and a traveller speak it: a host blocks and frees nights through commands, anyone
 * who sees a listing reads its calendar, and a search keeps to the blocked nights and the stay limits.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-calendar-')), 'openstay.sqlite');

// The nights below are in July 2026: the clock is set to June 2026, so each one is ahead of today (ADR 21).
beforeAll(() => freezeClockAt('2026-06-20T10:00:00.000Z'));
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

/** Drafts a listing and, unless told otherwise, publishes it. Answers its id. */
async function listing(token: string, changes: Record<string, unknown> = {}, publish = true): Promise<string> {
  const done = await command('POST', '/listings', { ...LOFT, ...changes }, token);
  expect(done.status).toBe('SUCCESS');
  const id = done.result as string;
  if (publish) expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

const block = (id: string, from: string, to: string, token?: string) =>
  command('POST', `/listings/${id}/block`, { from, to }, token);
const unblock = (id: string, from: string, to: string, token?: string) =>
  command('POST', `/listings/${id}/unblock`, { from, to }, token);
const calendar = (id: string, from: string, to: string, token?: string) =>
  call('GET', `/listings/${id}/calendar?from=${from}&to=${to}`, undefined, token);
const search = (query: string) => call('GET', `/listings?${query}`);

describe('the calendar', () => {
  let host: string;
  let stranger: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith('mara.host@example.org', ['host']);
    stranger = await accountWith('nico.traveller@example.org', ['traveller']);
    loft = await listing(host);
  });

  it('blocks a range of nights and shows each night of the range in date order, blocked or free', async () => {
    expect((await block(loft, '2026-07-02', '2026-07-04', host)).status).toBe('SUCCESS');

    const response = await calendar(loft, '2026-07-01', '2026-07-05');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      { date: '2026-07-01', available: true },
      { date: '2026-07-02', available: false },
      { date: '2026-07-03', available: false },
      { date: '2026-07-04', available: true },
    ]);
  });

  it('frees blocked nights the same way, and a night that is not blocked changes nothing', async () => {
    expect((await unblock(loft, '2026-07-02', '2026-07-03', host)).status).toBe('SUCCESS');
    expect((await unblock(loft, '2026-07-10', '2026-07-12', host)).status).toBe('SUCCESS');

    const body = await (await calendar(loft, '2026-07-01', '2026-07-04')).json();
    expect(body.map((night: { available: boolean }) => night.available)).toEqual([true, true, false]);
  });

  it('accepts a block over nights already blocked, and changes nothing that was not', async () => {
    expect((await block(loft, '2026-07-03', '2026-07-05', host)).status).toBe('SUCCESS');
    expect((await block(loft, '2026-07-03', '2026-07-05', host)).status).toBe('SUCCESS');

    const body = await (await calendar(loft, '2026-07-02', '2026-07-06')).json();
    expect(body.map((night: { available: boolean }) => night.available)).toEqual([true, false, false, true]);
  });

  it('answers one night per date for a range of 365 nights, the most a range may name', async () => {
    const body = await (await calendar(loft, '2026-01-01', '2027-01-01')).json();
    expect(body).toHaveLength(365);
    expect(body[0]).toEqual({ date: '2026-01-01', available: true });
    expect(body[364]).toEqual({ date: '2026-12-31', available: true });
  });

  it('refuses a range with no night or more than 365 nights, a day that does not exist, behind the 202', async () => {
    const refusals = await Promise.all([
      block(loft, '2026-08-01', '2026-08-01', host),
      block(loft, '2026-08-01', '2027-08-02', host),
      block(loft, '2026-02-30', '2026-03-02', host),
    ]);
    expect(refusals.map(done => done.error?.type)).toEqual(['NoNightInRange', 'TooManyNights', 'InvalidNightDate']);
  });

  it('answers 400 for a range of the wrong shape, before the domain sees it', async () => {
    expect((await call('POST', `/listings/${loft}/block`, { from: '2026-08-01' }, host)).status).toBe(400);
    expect((await call('GET', `/listings/${loft}/calendar?from=2026-08-01`, undefined, host)).status).toBe(400);
  });

  it('lets only the host of the listing block and free its nights', async () => {
    const byStranger = await block(loft, '2026-09-01', '2026-09-03', stranger);
    expect(byStranger.error?.type).toBe('NotTheHostOfListing');

    const anonymous = await block(loft, '2026-09-01', '2026-09-03');
    expect(anonymous.status).toBe('ERROR');

    const freed = await unblock(loft, '2026-07-03', '2026-07-04', stranger);
    expect(freed.error?.type).toBe('NotTheHostOfListing');
    expect((await (await calendar(loft, '2026-07-03', '2026-07-04')).json())[0].available).toBe(false);
  });

  it('refuses a block of a listing that does not exist', async () => {
    const done = await block('00000000-0000-4000-8000-000000000000', '2026-07-01', '2026-07-02', host);
    expect(done.error?.type).toBe('NotFound');
  });

  it('shows the calendar of a published listing to anyone, and of a draft to its host alone', async () => {
    expect((await calendar(loft, '2026-07-01', '2026-07-02')).status).toBe(200);

    const draft = await listing(host, { title: 'Hidden loft' }, false);
    expect((await calendar(draft, '2026-07-01', '2026-07-02', host)).status).toBe(200);
    expect((await calendar(draft, '2026-07-01', '2026-07-02', stranger)).status).toBe(404);
    expect((await calendar(draft, '2026-07-01', '2026-07-02')).status).toBe(404);
    expect((await calendar('00000000-0000-4000-8000-000000000000', '2026-07-01', '2026-07-02')).status).toBe(404);
  });

  it('answers 400 to a calendar read of a range with no night', async () => {
    expect((await calendar(loft, '2026-07-02', '2026-07-02')).status).toBe(400);
  });

  it('keeps the calendars of two listings apart', async () => {
    const other = await listing(host, { title: 'Other loft' });
    await block(other, '2026-07-01', '2026-07-08', host);

    const body = await (await calendar(loft, '2026-07-01', '2026-07-02')).json();
    expect(body).toEqual([{ date: '2026-07-01', available: true }]);
  });
});

describe('search and the calendar and the stay limits', () => {
  let host: string;
  let blocked: string;
  let short: string;
  let open: string;

  beforeAll(async () => {
    host = await accountWith('oli.host@example.org', ['host']);
    blocked = await listing(host, { title: 'Blocked loft', city: 'Porto' });
    short = await listing(host, { title: 'Short-stay loft', city: 'Porto' });
    open = await listing(host, { title: 'Open loft', city: 'Porto' });

    expect((await block(blocked, '2026-07-02', '2026-07-03', host)).status).toBe('SUCCESS');
    const limits = await command('PUT', `/listings/${short}/stay-limits`, { minNights: 5, maxNights: 10 }, host);
    expect(limits.status).toBe('SUCCESS');
  });

  it('does not find a listing whose calendar blocks one of the nights of the stay', async () => {
    const found = (await (await search('city=Porto&checkIn=2026-07-01&checkOut=2026-07-04')).json()) as {
      id: string;
    }[];
    expect(found.map(item => item.id)).not.toContain(blocked);
    expect(found.map(item => item.id)).toContain(open);
  });

  it('finds the listing again for a stay that avoids the blocked night', async () => {
    const found = (await (await search('city=Porto&checkIn=2026-07-03&checkOut=2026-07-05')).json()) as {
      id: string;
    }[];
    expect(found.map(item => item.id)).toEqual(expect.arrayContaining([blocked, open]));
  });

  it('does not find a listing for a stay shorter or longer than the listing takes', async () => {
    const shortStay = (await (await search('city=Porto&checkIn=2026-07-01&checkOut=2026-07-03')).json()) as {
      id: string;
    }[];
    expect(shortStay.map(item => item.id)).not.toContain(short);

    const longStay = (await (await search('city=Porto&checkIn=2026-07-01&checkOut=2026-07-20')).json()) as {
      id: string;
    }[];
    expect(longStay.map(item => item.id)).not.toContain(short);

    const fitting = (await (await search('city=Porto&checkIn=2026-07-10&checkOut=2026-07-15')).json()) as {
      id: string;
    }[];
    expect(fitting.map(item => item.id)).toContain(short);
  });

  it('finds every listing of the city without dates, whatever the stay limits and blocks', async () => {
    const found = (await (await search('city=Porto')).json()) as { id: string }[];
    expect(found.map(item => item.id)).toEqual(expect.arrayContaining([blocked, short, open]));
  });
});
