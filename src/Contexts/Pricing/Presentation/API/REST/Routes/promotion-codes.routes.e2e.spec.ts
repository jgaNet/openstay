import { freshDatabaseUrl } from '@Bootstrap/Testing/freshDatabaseUrl';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * Promotion codes over HTTP (feature 43): a host creates a code on a listing and lists it with its uses left; a quote given with a code
 * takes its discount when it is the largest, and keeps the code; a booking from a quote with the code takes one use, and the last use
 * cannot be taken twice.
 */
let app: FastifyApplication;
let api: string;

// Today, for these tests, is 15 December 2098, so the stays below are in the future.
beforeAll(() => freezeClockAt('2098-12-15T10:00:00.000Z'));
afterAll(() => releaseClock());

beforeAll(async () => {
  process.env.DATABASE_URL = await freshDatabaseUrl();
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
  nightlyPrice: 10000,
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

async function listing(token: string): Promise<string> {
  const done = await command('POST', '/listings', LOFT, token);
  const id = done.result as string;
  expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

/** Asks for a quote with an optional code, and reads it back: its lines, its total and the code it kept. */
async function quoteOf(token: string, listingId: string, checkIn: string, checkOut: string, code?: string) {
  const body: Record<string, unknown> = { listingId, checkIn, checkOut, guests: 2 };
  if (code !== undefined) body.code = code;
  const done = await command('POST', '/quotes', body, token);
  if (done.status !== 'SUCCESS') return done;
  return (await call('GET', `/quotes/${done.result}`, undefined, token)).json();
}

const promotionLines = (quote: { lines: { label: string }[] }) =>
  quote.lines.filter(line => line.label === 'Promotion code discount');

describe('promotion codes', () => {
  let host: string;
  let stranger: string;
  let traveller: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith('ana.host@example.org', ['host']);
    stranger = await accountWith('bruno.host@example.org', ['host']);
    traveller = await accountWith('carla.traveller@example.org', ['traveller']);
    loft = await listing(host);
  });

  it('is created by the host, answered with the code’s id, and listed in capitals with its uses left', async () => {
    const done = await command('POST', `/listings/${loft}/codes`, { code: 'summer20', percent: 20, uses: 2 }, host);
    expect(done.status).toBe('SUCCESS');
    expect(done.result).toEqual({ id: expect.any(String) });

    const listed = await (await call('GET', `/listings/${loft}/codes`, undefined, host)).json();
    expect(listed).toEqual([{ id: done.result.id, code: 'SUMMER20', percent: 20, uses: 2, usesLeft: 2 }]);
  });

  it('is refused when its text is taken on the listing (in any case), or is not a code', async () => {
    expect(
      (await command('POST', `/listings/${loft}/codes`, { code: 'Summer20', percent: 5, uses: 1 }, host)).status,
    ).toBe('ERROR');
    expect((await command('POST', `/listings/${loft}/codes`, { code: 'ABC', percent: 5, uses: 1 }, host)).status).toBe(
      'ERROR',
    );
    expect(
      (await command('POST', `/listings/${loft}/codes`, { code: 'WINTER26', percent: 0, uses: 1 }, host)).status,
    ).toBe('ERROR');
    expect(
      (await command('POST', `/listings/${loft}/codes`, { code: 'WINTER26', percent: 5, uses: 0 }, host)).status,
    ).toBe('ERROR');
    expect((await call('POST', `/listings/${loft}/codes`, { code: 'WINTER26', percent: 5 }, host)).status).toBe(400);
  });

  it('is refused to a stranger and to a traveller, and a listing nobody knows is not found', async () => {
    const body = { code: 'FRIEND01', percent: 10, uses: 1 };
    expect((await command('POST', `/listings/${loft}/codes`, body, stranger)).status).toBe('ERROR');
    expect((await command('POST', `/listings/${loft}/codes`, body, traveller)).status).toBe('ERROR');
    expect((await command('POST', '/listings/nobody/codes', body, host)).status).toBe('ERROR');
    expect((await call('GET', `/listings/${loft}/codes`, undefined, stranger)).status).not.toBe(200);
  });

  it('gives its discount on a quote as one line, and the quote keeps the code in capitals', async () => {
    const quote = await quoteOf(traveller, loft, '2098-12-18', '2098-12-21', 'summer20');
    // Three nights at 10 000 cents are 30 000; 20 % of them is 6 000 cents off the nights.
    expect(promotionLines(quote)).toEqual([{ label: 'Promotion code discount', for: 'host', amount: -6000 }]);
    expect(quote.code).toBe('SUMMER20');
    expect(quote.total).toBe(30000 - 6000 + 3000);
  });

  it('is refused on a quote when it is unknown on the listing, and a quote without one keeps no code', async () => {
    expect(await quoteOf(traveller, loft, '2098-12-18', '2098-12-21', 'NOPE1234')).toMatchObject({ status: 'ERROR' });
    const plain = await quoteOf(traveller, loft, '2098-12-18', '2098-12-21');
    expect(plain.code).toBeNull();
    expect(promotionLines(plain)).toEqual([]);
  });

  it('takes one use when a booking is made from its quote, and of two bookings for the last use, one is refused', async () => {
    const other = await listing(host);
    await command('POST', `/listings/${other}/codes`, { code: 'LASTONE1', percent: 10, uses: 1 }, host);

    const first = await quoteOf(traveller, other, '2098-12-18', '2098-12-21', 'LASTONE1');
    const second = await quoteOf(traveller, other, '2098-12-22', '2098-12-25', 'LASTONE1');
    expect(first.code).toBe('LASTONE1');
    expect(second.code).toBe('LASTONE1');

    // Both are booked at the same moment, for the last use.
    const booked = await Promise.all([
      command('POST', '/bookings', { quoteId: first.id }, traveller),
      command('POST', '/bookings', { quoteId: second.id }, traveller),
    ]);
    expect(booked.map(done => done.status).sort()).toEqual(['ERROR', 'SUCCESS']);

    const [left] = await (await call('GET', `/listings/${other}/codes`, undefined, host)).json();
    expect(left.usesLeft).toBe(0);
  });
});
