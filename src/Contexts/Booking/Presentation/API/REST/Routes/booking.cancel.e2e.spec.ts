import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * Cancelling a booking over HTTP (ADR 9): a traveller or the host cancels a confirmed booking, once. What is owed back follows
 * the policy the booking was made under, by the days before check-in; nothing is refunded, only owed, and its nights are free.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-cancel-')), 'openstay.sqlite');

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

const DAY_MS = 86_400_000;
/** The day `days` from today, as YYYY-MM-DD, in UTC: the day the server counts from. */
const dayFromToday = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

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

async function listing(token: string, changes: Record<string, unknown> = {}): Promise<string> {
  const done = await command('POST', '/listings', { ...LOFT, ...changes }, token);
  expect(done.status).toBe('SUCCESS');
  const id = done.result as string;
  expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

const ask = (token: string, listingId: string, checkIn: string, checkOut: string, guests: number) =>
  command('POST', '/quotes', { listingId, checkIn, checkOut, guests }, token);

const book = (token: string, quoteId: string) => command('POST', '/bookings', { quoteId }, token);

const cancel = (token: string, bookingId: string) => command('POST', `/bookings/${bookingId}/cancel`, undefined, token);

const readBooking = async (id: string, token: string) =>
  (await call('GET', `/bookings/${id}`, undefined, token)).json();

/** A stay of two nights, `daysAhead` days from today, booked in the listing's own terms. */
async function bookedStay(token: string, listingId: string, daysAhead: number): Promise<string> {
  const checkIn = dayFromToday(daysAhead);
  const quoted = await ask(token, listingId, checkIn, dayFromToday(daysAhead + 2), 2);
  expect(quoted.status).toBe('SUCCESS');
  const done = await book(token, quoted.result);
  expect(done.status).toBe('SUCCESS');
  return done.result as string;
}

const sumFor = (lines: { for: string; amount: number }[], who: string) =>
  lines.filter(line => line.for === who).reduce((sum, line) => sum + line.amount, 0);

describe('cancelling a booking', () => {
  let host: string;
  let traveller: string;
  let other: string;

  beforeAll(async () => {
    host = await accountWith('ines.cancel@example.org', ['host']);
    traveller = await accountWith('tomas.cancel@example.org', ['traveller']);
    other = await accountWith('rita.cancel@example.org', ['traveller']);
  });

  it('is cancelled by its traveller, owes everything under a flexible policy ten days before, and frees its nights', async () => {
    const id = await listing(host, { title: 'Flexible loft', cancellationPolicy: 'flexible' });
    const booking = await bookedStay(traveller, id, 10);

    const before = await readBooking(booking, traveller);
    expect(before.status).toBe('confirmed');
    expect(before.cancellation).toBeUndefined();
    expect(before.refund).toBeUndefined();

    expect((await cancel(traveller, booking)).status).toBe('SUCCESS');

    const after = await readBooking(booking, traveller);
    expect(after.status).toBe('cancelled');
    expect(after.cancellation).toEqual({ by: 'traveller', at: expect.any(String), refundable: after.total });
    expect(after.refund).toEqual({ amount: after.total, status: 'owed' });

    // The nights are free again: another traveller may quote and book them.
    const quoted = await ask(other, id, dayFromToday(10), dayFromToday(12), 2);
    expect(quoted.status).toBe('SUCCESS');
  });

  it('owes the tourist tax and half the host lines two days before under a moderate policy', async () => {
    const id = await listing(host, { title: 'Moderate loft' });
    const booking = await bookedStay(traveller, id, 2);
    const made = await readBooking(booking, traveller);

    expect((await cancel(traveller, booking)).status).toBe('SUCCESS');

    const after = await readBooking(booking, traveller);
    const expected = sumFor(made.lines, 'external') + Math.floor(sumFor(made.lines, 'host') / 2);
    expect(after.refund).toEqual({ amount: expected, status: 'owed' });
  });

  it('is cancelled by its host, who owes everything whatever the policy', async () => {
    const id = await listing(host, { title: 'Strict loft', cancellationPolicy: 'strict' });
    const booking = await bookedStay(traveller, id, 2);

    expect((await cancel(host, booking)).status).toBe('SUCCESS');

    const after = await readBooking(booking, traveller);
    expect(after.cancellation.by).toBe('host');
    expect(after.refund).toEqual({ amount: after.total, status: 'owed' });
  });

  it('refuses a stranger, a second cancellation, and a request still waiting for its host', async () => {
    const id = await listing(host, { title: 'Refused loft', cancellationPolicy: 'flexible' });
    const booking = await bookedStay(traveller, id, 10);

    expect((await cancel(other, booking)).status).toBe('ERROR');
    expect((await readBooking(booking, traveller)).status).toBe('confirmed');

    expect((await cancel(traveller, booking)).status).toBe('SUCCESS');
    expect((await cancel(traveller, booking)).status).toBe('ERROR');
    expect((await cancel(host, booking)).status).toBe('ERROR');
    expect((await readBooking(booking, traveller)).cancellation.by).toBe('traveller');

    const requests = await listing(host, { title: 'Waiting loft' });
    expect((await command('PUT', `/listings/${requests}/booking-mode`, { mode: 'request' }, host)).status).toBe(
      'SUCCESS',
    );
    const waiting = await bookedStay(traveller, requests, 10);
    expect((await cancel(traveller, waiting)).status).toBe('ERROR');
    expect((await readBooking(waiting, traveller)).status).toBe('requested');
  });
});
