import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * A discount over HTTP: a stay of 7 nights or more takes the weekly discount off its nights, one of 28 nights the monthly
 * one; a quote shows it as a line of its own, and a quote given before the host changed the discount keeps it (ADR 20).
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-stay-discounts-')), 'openstay.sqlite');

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

/** Asks for a quote, and reads it back: its lines and its total. */
async function quoteOf(token: string, listingId: string, checkIn: string, checkOut: string) {
  const done = await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token);
  expect(done.status).toBe('SUCCESS');
  const response = await call('GET', `/quotes/${done.result}`, undefined, token);
  return response.json();
}

describe('discounts on a stay', () => {
  let host: string;
  let traveller: string;
  let loft: string;

  beforeAll(async () => {
    host = await accountWith('ines.host@example.org', ['host']);
    traveller = await accountWith('tomas.traveller@example.org', ['traveller']);
    loft = await listing(host);
    expect(
      (await command('PUT', `/listings/${loft}/discounts`, { weeklyPercent: 10, monthlyPercent: 20 }, host)).status,
    ).toBe('SUCCESS');
  });

  it('take nothing off a stay shorter than 7 nights', async () => {
    const quote = await quoteOf(traveller, loft, '2099-09-01', '2099-09-07');
    expect(quote.lines.map((line: { label: string }) => line.label)).toEqual([
      'Nights',
      'Cleaning fee',
      'Tourist tax',
      'Platform share',
    ]);
    expect(quote.total).toBe(60000 + 3000);
  });

  it('take the weekly discount off the nights of a stay of 7 nights, as a line of its own for the host', async () => {
    const quote = await quoteOf(traveller, loft, '2099-09-01', '2099-09-08');
    expect(quote.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 70000 },
      { label: 'Weekly discount', for: 'host', amount: -7000 },
      { label: 'Cleaning fee', for: 'host', amount: 3000 },
      { label: 'Tourist tax', for: 'external', amount: 0 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ]);
    expect(quote.total).toBe(66000);
  });

  it('take the monthly discount instead of the weekly one from 28 nights', async () => {
    const quote = await quoteOf(traveller, loft, '2099-10-01', '2099-10-29');
    expect(quote.lines.find((line: { label: string }) => line.label === 'Monthly discount')).toEqual({
      label: 'Monthly discount',
      for: 'host',
      amount: -56000,
    });
    expect(quote.total).toBe(280000 - 56000 + 3000);
  });

  it('keep the discount a quote was given with, when the host changes it afterwards', async () => {
    const before = await quoteOf(traveller, loft, '2099-11-01', '2099-11-08');
    expect(
      (await command('PUT', `/listings/${loft}/discounts`, { weeklyPercent: 0, monthlyPercent: 0 }, host)).status,
    ).toBe('SUCCESS');

    const kept = await (await call('GET', `/quotes/${before.id}`, undefined, traveller)).json();
    expect(kept.lines.find((line: { label: string }) => line.label === 'Weekly discount')).toEqual({
      label: 'Weekly discount',
      for: 'host',
      amount: -7000,
    });

    const after = await quoteOf(traveller, loft, '2099-11-01', '2099-11-08');
    expect(after.lines.some((line: { label: string }) => line.label === 'Weekly discount')).toBe(false);
  });
});
