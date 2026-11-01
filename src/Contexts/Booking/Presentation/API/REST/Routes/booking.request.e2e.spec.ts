import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * A request to book over HTTP (ADR 8): a host sets a listing to request mode; a traveller's booking of it waits for the host,
 * holds its nights meanwhile, and is accepted or declined by its host alone. An instant listing still confirms at once.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-request-')), 'openstay.sqlite');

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

const readBooking = async (id: string, token: string) =>
  (await call('GET', `/bookings/${id}`, undefined, token)).json();

const setMode = (mode: string, token: string, id: string) =>
  command('PUT', `/listings/${id}/booking-mode`, { mode }, token);

/** Whether a search for the stay finds the listing. */
async function searchFinds(id: string, checkIn: string, checkOut: string): Promise<boolean> {
  const found = await (
    await call('GET', `/listings?city=Lisbon&guests=2&checkIn=${checkIn}&checkOut=${checkOut}`)
  ).json();
  return found.some((listing: { id: string }) => listing.id === id);
}

describe('a request to book', () => {
  let host: string;
  let traveller: string;
  let other: string;
  let requestLoft: string;
  let instantLoft: string;

  beforeAll(async () => {
    host = await accountWith('ines.host@example.org', ['host']);
    traveller = await accountWith('tomas.traveller@example.org', ['traveller']);
    other = await accountWith('rita.traveller@example.org', ['traveller']);
    requestLoft = await listing(host);
    instantLoft = await listing(host, { title: 'Garden flat' });
  });

  it('is instant until its host sets it to request, and a value the domain does not allow is refused', async () => {
    expect((await (await call('GET', `/listings/${requestLoft}`, undefined, host)).json()).bookingMode).toBe('instant');

    expect((await setMode('sometimes', host, requestLoft)).status).toBe('ERROR');
    expect((await setMode('request', traveller, requestLoft)).status).toBe('ERROR');
    expect((await setMode('request', host, requestLoft)).status).toBe('SUCCESS');
    expect((await (await call('GET', `/listings/${requestLoft}`, undefined, host)).json()).bookingMode).toBe('request');
  });

  it('confirms at once in an instant listing', async () => {
    const quoted = await ask(traveller, instantLoft, '2099-06-02', '2099-06-04', 2);
    const done = await book(traveller, quoted.result);
    expect(done.status).toBe('SUCCESS');
    expect((await readBooking(done.result, traveller)).status).toBe('confirmed');
  });

  let waiting: string;

  it('waits for its host, holds its nights meanwhile, and is read as requested until an expiry', async () => {
    const quoted = await ask(traveller, requestLoft, '2099-08-02', '2099-08-04', 2);
    expect(quoted.status).toBe('SUCCESS');
    const done = await book(traveller, quoted.result);
    expect(done.status).toBe('SUCCESS');
    waiting = done.result;

    const booking = await readBooking(waiting, traveller);
    expect(booking.status).toBe('requested');
    expect(Date.parse(booking.expiresAt)).toBeGreaterThan(Date.now());
  });

  it('keeps the nights held: nobody else quotes them, search does not find them, and the host cannot block them', async () => {
    expect((await ask(other, requestLoft, '2099-08-02', '2099-08-04', 2)).status).toBe('ERROR');
    expect(await searchFinds(requestLoft, '2099-08-02', '2099-08-04')).toBe(false);
    expect(
      (await command('POST', `/listings/${requestLoft}/block`, { from: '2099-08-02', to: '2099-08-03' }, host)).status,
    ).toBe('ERROR');
  });

  it('is accepted by its host alone, and is then confirmed', async () => {
    expect((await command('POST', `/bookings/${waiting}/accept`, undefined, traveller)).status).toBe('ERROR');
    expect((await command('POST', `/bookings/${waiting}/accept`, undefined, host)).status).toBe('SUCCESS');

    const booking = await readBooking(waiting, traveller);
    expect(booking.status).toBe('confirmed');
    expect(booking.expiresAt).toBeNull();
    expect((await command('POST', `/bookings/${waiting}/decline`, undefined, host)).status).toBe('ERROR');
  });

  it('is declined by its host, and its nights are free again', async () => {
    const quoted = await ask(traveller, requestLoft, '2099-09-02', '2099-09-04', 2);
    const done = await book(traveller, quoted.result);
    expect(done.status).toBe('SUCCESS');
    const id = done.result as string;

    expect((await command('POST', `/bookings/${id}/decline`, undefined, other)).status).toBe('ERROR');
    expect((await command('POST', `/bookings/${id}/decline`, undefined, host)).status).toBe('SUCCESS');
    expect((await readBooking(id, traveller)).status).toBe('declined');

    expect(await searchFinds(requestLoft, '2099-09-02', '2099-09-04')).toBe(true);
    const calendar = await (
      await call('GET', `/listings/${requestLoft}/calendar?from=2099-09-02&to=2099-09-04`, undefined, host)
    ).json();
    expect(calendar.every((night: { available: boolean }) => night.available)).toBe(true);
    expect((await command('POST', `/bookings/${id}/accept`, undefined, host)).status).toBe('ERROR');
  });
});
