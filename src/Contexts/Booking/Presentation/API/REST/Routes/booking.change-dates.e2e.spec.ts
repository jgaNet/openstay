import { freshDatabaseUrl } from '@Bootstrap/Testing/freshDatabaseUrl';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * Changing a booking's dates over HTTP (ADR 23): the traveller of a confirmed booking moves it to other dates, priced at today's
 * terms. The nights it held are its own, the old ones it leaves are free, and the new ones must all be given. The history says
 * so, and the host is not told again.
 */
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  process.env.DATABASE_URL = await freshDatabaseUrl();
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const LOFT = {
  title: 'Dock-side loft',
  city: 'Porto',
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

const changeDates = (token: string, bookingId: string, checkIn: string, checkOut: string) =>
  command('POST', `/bookings/${bookingId}/change-dates`, { checkIn, checkOut }, token);

const readBooking = async (id: string, token: string) =>
  (await call('GET', `/bookings/${id}`, undefined, token)).json();

const readHistory = async (id: string, token: string) =>
  (await call('GET', `/bookings/${id}/history`, undefined, token)).json();

/** A stay of two nights, `daysAhead` days from today, booked in the listing's own terms. */
async function bookedStay(token: string, listingId: string, daysAhead: number): Promise<string> {
  const quoted = await ask(token, listingId, dayFromToday(daysAhead), dayFromToday(daysAhead + 2), 2);
  expect(quoted.status).toBe('SUCCESS');
  const done = await book(token, quoted.result);
  expect(done.status).toBe('SUCCESS');
  return done.result as string;
}

describe('changing the dates of a booking', () => {
  let host: string;
  let traveller: string;
  let other: string;

  beforeAll(async () => {
    host = await accountWith('ines.dates@example.org', ['host']);
    traveller = await accountWith('tomas.dates@example.org', ['traveller']);
    other = await accountWith('rita.dates@example.org', ['traveller']);
  });

  it('moves a confirmed booking at once, keeps the nights it held, frees the ones it leaves, and records a changed step', async () => {
    const id = await listing(host, { title: 'Moving loft', cancellationPolicy: 'flexible' });
    const booking = await bookedStay(traveller, id, 10);
    const before = await readBooking(booking, traveller);

    // Nights 10 and 11 were held; the stay becomes nights 11, 12 and 13: night 11 is kept, night 10 is freed.
    expect((await changeDates(traveller, booking, dayFromToday(11), dayFromToday(14))).status).toBe('SUCCESS');

    const after = await readBooking(booking, traveller);
    expect(after.checkIn).toBe(dayFromToday(11));
    expect(after.checkOut).toBe(dayFromToday(14));
    expect(after.status).toBe('confirmed');
    expect(after.cancellationPolicy).toBe(before.cancellationPolicy);
    expect(after.houseRules).toEqual(before.houseRules);
    expect(after.lines.find((line: { label: string }) => line.label === 'Nights').amount).toBe(3 * LOFT.nightlyPrice);
    expect(after.total).toBe(after.lines.reduce((sum: number, line: { amount: number }) => sum + line.amount, 0));
    expect(after.total).not.toBe(before.total);
    // The nights shown are the new stay's, one per night, each at its price, and they add up to the nights line (feature 44).
    expect(after.nightlyPrices).toEqual([
      { date: dayFromToday(11), price: LOFT.nightlyPrice },
      { date: dayFromToday(12), price: LOFT.nightlyPrice },
      { date: dayFromToday(13), price: LOFT.nightlyPrice },
    ]);
    expect(before.nightlyPrices).toHaveLength(2);

    const history = await readHistory(booking, traveller);
    expect(history.at(-1)).toEqual({ status: 'changed', by: expect.any(String), at: expect.any(String) });

    // The night it left is free for another traveller; a night it now takes is not.
    expect((await ask(other, id, dayFromToday(10), dayFromToday(11), 2)).status).toBe('SUCCESS');
    expect((await ask(other, id, dayFromToday(13), dayFromToday(15), 2)).status).toBe('ERROR');
  });

  it('refuses new nights another booking holds, and changes nothing', async () => {
    const id = await listing(host, { title: 'Contested loft' });
    const booking = await bookedStay(traveller, id, 10);
    const rival = await bookedStay(other, id, 20);
    expect((await readBooking(rival, other)).status).toBe('confirmed');

    // The stay would take night 20, which the other booking holds.
    expect((await changeDates(traveller, booking, dayFromToday(19), dayFromToday(21))).status).toBe('ERROR');
    expect((await readBooking(booking, traveller)).checkIn).toBe(dayFromToday(10));
    expect((await readHistory(booking, traveller)).map((entry: { status: string }) => entry.status)).toEqual([
      'confirmed',
    ]);
  });

  it('refuses a stay the listing does not give, as a quote for those dates would', async () => {
    const id = await listing(host, { title: 'Limited loft' });
    const booking = await bookedStay(traveller, id, 10);

    expect((await command('PUT', `/listings/${id}/stay-limits`, { minNights: 2, maxNights: 3 }, host)).status).toBe(
      'SUCCESS',
    );
    expect((await changeDates(traveller, booking, dayFromToday(11), dayFromToday(11))).status).toBe('ERROR');
    expect((await changeDates(traveller, booking, dayFromToday(11), dayFromToday(12))).status).toBe('ERROR');
    expect((await changeDates(traveller, booking, dayFromToday(11), dayFromToday(16))).status).toBe('ERROR');
    expect((await readBooking(booking, traveller)).checkIn).toBe(dayFromToday(10));
  });

  it('refuses anyone but its traveller, a booking that is not confirmed, and a changed booking that was cancelled', async () => {
    const id = await listing(host, { title: 'Guarded loft' });
    const booking = await bookedStay(traveller, id, 10);

    expect((await changeDates(host, booking, dayFromToday(11), dayFromToday(13))).status).toBe('ERROR');
    expect((await changeDates(other, booking, dayFromToday(11), dayFromToday(13))).status).toBe('ERROR');
    expect((await readBooking(booking, traveller)).checkIn).toBe(dayFromToday(10));

    expect((await cancel(traveller, booking)).status).toBe('SUCCESS');
    expect((await changeDates(traveller, booking, dayFromToday(11), dayFromToday(13))).status).toBe('ERROR');
    expect((await readBooking(booking, traveller)).status).toBe('cancelled');
  });

  it('refuses dates that are not a stay at all, as a quote does', async () => {
    const id = await listing(host, { title: 'Backwards loft' });
    const booking = await bookedStay(traveller, id, 10);

    expect((await changeDates(traveller, booking, dayFromToday(12), dayFromToday(11))).status).toBe('ERROR');
    expect((await readBooking(booking, traveller)).checkOut).toBe(dayFromToday(12));
  });

  it('refuses a body whose shape is wrong, for the transport, before anything is decided', async () => {
    const id = await listing(host, { title: 'Shaped loft' });
    const booking = await bookedStay(traveller, id, 10);

    const response = await call('POST', `/bookings/${booking}/change-dates`, { checkIn: dayFromToday(11) }, traveller);
    expect(response.status).toBe(400);
  });
});
