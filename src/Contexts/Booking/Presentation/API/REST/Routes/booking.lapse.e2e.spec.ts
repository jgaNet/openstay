import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * A confirmed booking nobody pays lapses (feature 30, ADR 34). The payment deadline is a fact of the deployment (PAYMENT_TTL_SECONDS),
 * so this runs its own application with an hour. The sweep is run here as the jobs timer would run it: before the deadline it lapses
 * nothing; past it, it lapses the booking once, with nobody acting, and frees its nights for good. A lapsed booking is no longer
 * cancelled. The payment's deadline is shown with the payment.
 */
let app: FastifyApplication;
let api: string;
let sweep: typeof import('@Contexts/Booking/module.local').lapseUnpaidBookings;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-lapse-')), 'openstay.sqlite');

const HOUR_MS = 3_600_000;

beforeAll(async () => {
  process.env.DATABASE_PATH = databasePath;
  process.env.PAYMENT_TTL_SECONDS = '3600';
  // Both are imported here, once, so that the application and the sweep share one module registry and one database connection
  // (the test runner resets the registry before each test).
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  ({ lapseUnpaidBookings: sweep } = await import('@Contexts/Booking/module.local'));
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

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
  expect((await command('POST', '/accounts', { email, password: 'correct horse', roles })).status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  return token;
}

const DAY_MS = 86_400_000;
const dayFromToday = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

async function listing(token: string): Promise<string> {
  const created = await command(
    'POST',
    '/listings',
    {
      title: 'Quay flat',
      city: 'Lisbon',
      capacity: 2,
      nightlyPrice: 18000,
      cleaningFee: 0,
      cancellationPolicy: 'moderate',
    },
    token,
  );
  expect(created.status).toBe('SUCCESS');
  const id = created.result as string;
  expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

async function quoteFor(token: string, listingId: string, daysAhead: number): Promise<string> {
  const quoted = await command(
    'POST',
    '/quotes',
    { listingId, checkIn: dayFromToday(daysAhead), checkOut: dayFromToday(daysAhead + 2), guests: 2 },
    token,
  );
  expect(quoted.status).toBe('SUCCESS');
  return quoted.result as string;
}

const read = async (id: string, token: string) => (await call('GET', `/bookings/${id}`, undefined, token)).json();

describe('a confirmed booking nobody pays', () => {
  it('lapses once its deadline is up, with nobody acting, and frees its nights', async () => {
    const host = await accountWith('ana.lapse@example.org', ['host']);
    const traveller = await accountWith('bruno.lapse@example.org', ['traveller']);
    const other = await accountWith('carla.lapse@example.org', ['traveller']);
    const listingId = await listing(host);

    const booked = await command('POST', '/bookings', { quoteId: await quoteFor(traveller, listingId, 20) }, traveller);
    expect(booked.status).toBe('SUCCESS');
    const bookingId = booked.result as string;
    expect((await read(bookingId, traveller)).status).toBe('confirmed');

    // Before the deadline nothing lapses, however often the sweep runs.
    expect(await sweep.run(app.executionContext('lapse-before'), new Date().toISOString())).toBe(0);
    expect((await read(bookingId, traveller)).status).toBe('confirmed');

    const past = new Date(Date.now() + 2 * HOUR_MS).toISOString();
    expect(await sweep.run(app.executionContext('lapse-past'), past)).toBe(1);
    expect(await sweep.run(app.executionContext('lapse-past-again'), past)).toBe(0);

    const lapsed = await read(bookingId, traveller);
    expect(lapsed.status).toBe('lapsed');
    expect(lapsed.payment).toEqual(expect.objectContaining({ status: 'due', amount: lapsed.total }));
    // The deadline was an hour after the confirmation, which was a moment ago.
    const untilDue = Date.parse(lapsed.payment.dueBy) - Date.now();
    expect(untilDue).toBeLessThanOrEqual(HOUR_MS);
    expect(untilDue).toBeGreaterThan(HOUR_MS - 60_000 - 2 * HOUR_MS);

    // Its history says it lapsed at its deadline, by nobody.
    const history = await (await call('GET', `/bookings/${bookingId}/history`, undefined, host)).json();
    expect(history.at(-1)).toEqual({ status: 'lapsed', by: null, at: lapsed.payment.dueBy });

    // The nights are free again: another traveller books the same stay.
    const rebooked = await command('POST', '/bookings', { quoteId: await quoteFor(other, listingId, 20) }, other);
    expect(rebooked.status).toBe('SUCCESS');

    // A lapsed booking is no longer cancelled.
    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe('ERROR');
    expect((await read(bookingId, traveller)).status).toBe('lapsed');
  });
});
