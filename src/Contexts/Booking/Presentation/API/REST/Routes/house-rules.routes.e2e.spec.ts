import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * House rules over HTTP: a quote shows the rules its listing stated when it was given, and a booking keeps the rules its
 * quote showed, whatever the host declares afterwards (ADR 15).
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-house-rules-')), 'openstay.sqlite');

beforeAll(() => freezeClockAt('2098-12-15T10:00:00.000Z'));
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

const STATED = { pets: true, smoking: false, events: false, checkInFrom: '16:30', checkOutBefore: '10:00' };
const CHANGED = { pets: false, smoking: false, events: false, checkInFrom: '12:00', checkOutBefore: '09:00' };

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

describe('the house rules a quote and a booking keep', () => {
  let host: string;
  let traveller: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith('sol.host@example.org', ['host']);
    traveller = await accountWith('pia.traveller@example.org', ['traveller']);

    const drafted = await command('POST', '/listings', LOFT, host);
    loft = drafted.result as string;
    expect((await command('PUT', `/listings/${loft}/house-rules`, STATED, host)).status).toBe('SUCCESS');
    expect((await command('POST', `/listings/${loft}/publish`, undefined, host)).status).toBe('SUCCESS');
  });

  it('gives a quote the rules the listing stated, and keeps them when the host declares others', async () => {
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: loft, checkIn: '2099-07-02', checkOut: '2099-07-04', guests: 2 },
      traveller,
    );
    expect(quoted.status).toBe('SUCCESS');
    const quoteId = quoted.result as string;

    expect((await command('PUT', `/listings/${loft}/house-rules`, CHANGED, host)).status).toBe('SUCCESS');

    const quote = await (await call('GET', `/quotes/${quoteId}`, undefined, traveller)).json();
    expect(quote.houseRules).toEqual(STATED);
  });

  it('gives the quotes asked after the change the rules it stated', async () => {
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: loft, checkIn: '2099-08-02', checkOut: '2099-08-04', guests: 2 },
      traveller,
    );
    const quote = await (await call('GET', `/quotes/${quoted.result}`, undefined, traveller)).json();
    expect(quote.houseRules).toEqual(CHANGED);
  });

  it('books with the rules its quote showed, not the ones the listing states now', async () => {
    const quoted = await command(
      'POST',
      '/quotes',
      { listingId: loft, checkIn: '2099-09-02', checkOut: '2099-09-04', guests: 2 },
      traveller,
    );
    const quoteId = quoted.result as string;
    const quote = await (await call('GET', `/quotes/${quoteId}`, undefined, traveller)).json();
    expect(quote.houseRules).toEqual(CHANGED);

    expect((await command('PUT', `/listings/${loft}/house-rules`, STATED, host)).status).toBe('SUCCESS');

    const booked = await command('POST', '/bookings', { quoteId }, traveller);
    expect(booked.status).toBe('SUCCESS');
    const booking = await (await call('GET', `/bookings/${booked.result}`, undefined, traveller)).json();
    expect(booking.houseRules).toEqual(CHANGED);
  });
});
