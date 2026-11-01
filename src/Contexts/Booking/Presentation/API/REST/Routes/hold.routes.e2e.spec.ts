import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * Holding nights over HTTP (ADR 24): a traveller holds the nights of a stay while deciding. Nobody else can quote, book, hold or block
 * them, a search does not find the listing and the calendar shows them unavailable; the traveller who holds them books them; a release
 * frees them at once; a traveller holds at most three stays at a time.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-holds-')), 'openstay.sqlite');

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

async function listing(token: string, changes: Record<string, unknown> = {}): Promise<string> {
  const done = await command('POST', '/listings', { ...LOFT, ...changes }, token);
  expect(done.status).toBe('SUCCESS');
  const id = done.result as string;
  expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

const hold = (token: string, listingId: string, checkIn: string, checkOut: string, guests = 2) =>
  command('POST', '/holds', { listingId, checkIn, checkOut, guests }, token);

const release = (token: string, holdId: string) => command('POST', `/holds/${holdId}/release`, undefined, token);

const ask = (token: string, listingId: string, checkIn: string, checkOut: string, guests = 2) =>
  command('POST', '/quotes', { listingId, checkIn, checkOut, guests }, token);

const book = (token: string, quoteId: string) => command('POST', '/bookings', { quoteId }, token);

const myHolds = async (token: string) => (await call('GET', '/holds/mine', undefined, token)).json();

const searchFor = async (checkIn: string, checkOut: string) =>
  (await call('GET', `/listings?city=Lisbon&checkIn=${checkIn}&checkOut=${checkOut}&guests=2`)).json();

const calendarOf = async (listingId: string, from: string, to: string, token: string) =>
  (await call('GET', `/listings/${listingId}/calendar?from=${from}&to=${to}`, undefined, token)).json();

describe('holding nights', () => {
  let host: string;
  let tomas: string;
  let rita: string;

  beforeAll(async () => {
    host = await accountWith('ines.holds@example.org', ['host']);
    tomas = await accountWith('tomas.holds@example.org', ['traveller']);
    rita = await accountWith('rita.holds@example.org', ['traveller']);
  });

  it('holds the nights of a stay for its traveller, who sees the hold while it runs', async () => {
    const id = await listing(host, { title: 'Holding loft' });
    const made = await hold(tomas, id, '2026-07-10', '2026-07-12');
    expect(made.status).toBe('SUCCESS');

    const mine = await myHolds(tomas);
    expect(mine).toEqual([
      {
        id: made.result,
        listingId: id,
        checkIn: '2026-07-10',
        checkOut: '2026-07-12',
        guests: 2,
        expiresAt: expect.stringMatching(/^2026-06-20T10:15:00/),
      },
    ]);
    expect(await myHolds(rita)).toEqual([]);
  });

  it('keeps the held nights from everyone else: no quote, no booking, no hold, no block, no search, unavailable on the calendar', async () => {
    const id = await listing(host, { title: 'Shared loft' });
    const made = await hold(tomas, id, '2026-07-14', '2026-07-16');
    expect(made.status).toBe('SUCCESS');

    expect((await ask(rita, id, '2026-07-14', '2026-07-16')).status).toBe('ERROR');
    expect((await hold(rita, id, '2026-07-14', '2026-07-16')).status).toBe('ERROR');
    expect(
      (await command('POST', `/listings/${id}/block`, { from: '2026-07-14', to: '2026-07-16' }, host)).status,
    ).toBe('ERROR');
    expect((await searchFor('2026-07-14', '2026-07-16')).map((item: { id: string }) => item.id)).not.toContain(id);
    const calendar = await calendarOf(id, '2026-07-14', '2026-07-16', rita);
    expect(calendar).toEqual([
      { date: '2026-07-14', available: false },
      { date: '2026-07-15', available: false },
    ]);
  });

  it('lets its own traveller quote and book the nights, which uses the hold up', async () => {
    const id = await listing(host, { title: 'Booked loft' });
    const made = await hold(tomas, id, '2026-07-20', '2026-07-22');
    expect(made.status).toBe('SUCCESS');

    const quoted = await ask(tomas, id, '2026-07-20', '2026-07-22');
    expect(quoted.status).toBe('SUCCESS');
    const booked = await book(tomas, quoted.result);
    expect(booked.status).toBe('SUCCESS');

    expect(await myHolds(tomas)).toEqual(expect.not.arrayContaining([expect.objectContaining({ id: made.result })]));
    // The nights are the booking's now: nobody else can take them, and the hold cannot be released again.
    expect((await ask(rita, id, '2026-07-20', '2026-07-22')).status).toBe('ERROR');
    expect((await release(tomas, made.result)).status).toBe('ERROR');
  });

  it('frees its nights at once when released, and refuses a release of a hold that is over', async () => {
    const id = await listing(host, { title: 'Released loft' });
    const made = await hold(tomas, id, '2026-07-24', '2026-07-26');
    expect((await ask(rita, id, '2026-07-24', '2026-07-26')).status).toBe('ERROR');

    expect((await release(tomas, made.result)).status).toBe('SUCCESS');
    expect(await myHolds(tomas)).toEqual(expect.not.arrayContaining([expect.objectContaining({ id: made.result })]));
    expect((await ask(rita, id, '2026-07-24', '2026-07-26')).status).toBe('SUCCESS');

    expect((await release(tomas, made.result)).status).toBe('ERROR');
  });

  it('refuses a hold that is refused as a quote is, and a release by anyone but its traveller', async () => {
    const id = await listing(host, { title: 'Checked loft' });
    // The host of a listing cannot hold it, and a guest count above the capacity is refused (as a quote is).
    expect((await hold(host, id, '2026-07-28', '2026-07-30')).status).toBe('ERROR');
    expect((await hold(rita, id, '2026-07-28', '2026-07-30', 5)).status).toBe('ERROR');

    const made = await hold(tomas, id, '2026-07-28', '2026-07-30');
    expect((await release(rita, made.result)).status).toBe('ERROR');
    expect((await myHolds(tomas)).map((each: { id: string }) => each.id)).toContain(made.result);
  });

  it('refuses a fourth hold while a traveller holds three stays, and accepts one once a hold is released', async () => {
    const id = await listing(host, { title: 'Busy loft' });
    const zoe = await accountWith('zoe.holds@example.org', ['traveller']);
    const stays = [
      ['2026-08-01', '2026-08-03'],
      ['2026-08-05', '2026-08-07'],
      ['2026-08-09', '2026-08-11'],
    ];
    const made: string[] = [];
    for (const [from, to] of stays) {
      const done = await hold(zoe, id, from, to);
      expect(done.status).toBe('SUCCESS');
      made.push(done.result as string);
    }

    expect((await hold(zoe, id, '2026-08-13', '2026-08-15')).status).toBe('ERROR');
    expect((await release(zoe, made[0])).status).toBe('SUCCESS');
    expect((await hold(zoe, id, '2026-08-13', '2026-08-15')).status).toBe('SUCCESS');
    expect(await myHolds(zoe)).toHaveLength(3);
  });
});
