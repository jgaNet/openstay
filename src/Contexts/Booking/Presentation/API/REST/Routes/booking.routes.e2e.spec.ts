import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { freezeClockAt, releaseClock } from '@Bootstrap/Fastify/frozenClock';

/**
 * A booking over HTTP, as a traveller and a host speak it: a signed-in traveller books from a quote of theirs and reads the
 * booking back; the same night is never booked twice, however many ask for it at once; a key sent twice answers one booking;
 * the booked nights are unavailable everywhere; and each booking is read by its traveller and its host, and no one else.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-booking-')), 'openstay.sqlite');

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

async function call(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
  headers: Record<string, string> = {},
) {
  return fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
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

/** Asks for a quote; answers the operation's outcome, whose result is the quote's id when it succeeded. */
const ask = (token: string, listingId: string, checkIn: string, checkOut: string, guests: number) =>
  command('POST', '/quotes', { listingId, checkIn, checkOut, guests }, token);

/** Books from a quote; answers the operation's outcome, whose result is the booking's id when it succeeded. */
const book = (token: string, quoteId: string) =>
  command('POST', '/bookings', { quoteId }, token) as Promise<{
    status: string;
    result: string;
    error?: { type: string };
  }>;

const readBooking = (id: string, token?: string) => call('GET', `/bookings/${id}`, undefined, token);
const readQuote = (id: string, token?: string) => call('GET', `/quotes/${id}`, undefined, token);

describe('a booking', () => {
  let host: string;
  let traveller: string;
  let other: string;
  let loft: string;
  let lastBooking: string;

  beforeAll(async () => {
    host = await accountWith('mara.host@example.org', ['host']);
    traveller = await accountWith('nico.traveller@example.org', ['traveller']);
    other = await accountWith('ada.traveller@example.org', ['traveller']);
    loft = await listing(host);
  });

  it('is confirmed at once, with the lines, the total and the policy the quote showed', async () => {
    const quoted = await ask(traveller, loft, '2099-07-02', '2099-07-04', 2);
    const quote = await (await readQuote(quoted.result, traveller)).json();

    const done = await book(traveller, quoted.result);
    expect(done.status).toBe('SUCCESS');

    const response = await readBooking(done.result, traveller);
    expect(response.status).toBe(200);
    const { payment, ...shown } = await response.json();
    // Its payment is due once Payments has applied the confirmation, which runs after the commit (ADR 32).
    expect(payment === undefined || payment.status === 'due').toBe(true);
    expect(shown).toEqual({
      id: done.result,
      listingId: loft,
      travellerId: expect.any(String),
      hostId: expect.any(String),
      checkIn: '2099-07-02',
      checkOut: '2099-07-04',
      guests: 2,
      lines: quote.lines,
      total: quote.total,
      cancellationPolicy: 'moderate',
      houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
      status: 'confirmed',
      expiresAt: null,
      contact: { email: 'mara.host@example.org' },
    });
  });

  it('keeps the quote as it was given, whatever the listing says afterwards', async () => {
    const quoted = await ask(traveller, loft, '2099-08-01', '2099-08-03', 2);
    const quote = await (await readQuote(quoted.result, traveller)).json();
    expect((await command('PUT', `/listings/${loft}/tourist-tax`, { perGuestPerNight: 500 }, host)).status).toBe(
      'SUCCESS',
    );

    const done = await book(traveller, quoted.result);
    expect(done.status).toBe('SUCCESS');
    const booking = await (await readBooking(done.result, traveller)).json();
    expect(booking.lines).toEqual(quote.lines);
    expect(booking.total).toBe(27000);
  });

  it('is refused for a quote that is someone else’s', async () => {
    const quoted = await ask(traveller, loft, '2099-08-10', '2099-08-11', 1);
    const done = await book(other, quoted.result);
    expect(done.status).toBe('ERROR');
    expect(done.error?.type).toBe('NotYourQuote');
  });

  it('is refused when the listing is no longer published', async () => {
    const soon = await listing(host, { title: 'Suspended soon' });
    const quoted = await ask(traveller, soon, '2099-08-20', '2099-08-21', 1);
    expect((await command('POST', `/listings/${soon}/suspend`, undefined, host)).status).toBe('SUCCESS');

    const done = await book(traveller, quoted.result);
    expect(done.status).toBe('ERROR');
    expect(done.error?.type).toBe('ListingNoLongerPublished');
  });

  it('is refused for a night taken since the quote, and the first booking holds it', async () => {
    const quoted1 = await ask(traveller, loft, '2099-09-01', '2099-09-03', 1);
    const quoted2 = await ask(other, loft, '2099-09-02', '2099-09-04', 1);
    expect((await book(traveller, quoted1.result)).status).toBe('SUCCESS');

    const done = await book(other, quoted2.result);
    expect(done.status).toBe('ERROR');
    expect(done.error?.type).toBe('NightsTaken');
  });

  it('confirms exactly one of several travellers who book the same nights at the same moment', async () => {
    const travellers = await Promise.all([1, 2, 3, 4].map(n => accountWith(`crowd.${n}@example.org`, ['traveller'])));
    const quotes = await Promise.all(travellers.map(token => ask(token, loft, '2099-10-05', '2099-10-07', 1)));
    expect(quotes.every(quote => quote.status === 'SUCCESS')).toBe(true);

    const done = await Promise.all(travellers.map((token, i) => book(token, quotes[i].result)));
    expect(done.filter(d => d.status === 'SUCCESS')).toHaveLength(1);
    expect(done.filter(d => d.status === 'ERROR').every(d => d.error?.type === 'NightsTaken')).toBe(true);
  });

  it('answers the booking an Idempotency-Key was used for, and makes no other', async () => {
    const quoted = await ask(traveller, loft, '2099-11-01', '2099-11-03', 1);
    const first = await outcome(
      (
        await (
          await call('POST', '/bookings', { quoteId: quoted.result }, traveller, { 'Idempotency-Key': 'trip-42' })
        ).json()
      ).operationId,
      traveller,
    );
    const again = await outcome(
      (
        await (
          await call('POST', '/bookings', { quoteId: quoted.result }, traveller, { 'Idempotency-Key': 'trip-42' })
        ).json()
      ).operationId,
      traveller,
    );
    expect(first.status).toBe('SUCCESS');
    expect(again).toEqual(expect.objectContaining({ status: 'SUCCESS', result: first.result }));

    const mine = await (await call('GET', '/bookings/mine', undefined, traveller)).json();
    expect(mine.filter((booking: { id: string }) => booking.id === first.result)).toHaveLength(1);
  });

  it('keeps an Idempotency-Key to the traveller who sent it', async () => {
    const quoted = await ask(other, loft, '2099-11-10', '2099-11-11', 1);
    const done = await outcome(
      (
        await (
          await call('POST', '/bookings', { quoteId: quoted.result }, other, { 'Idempotency-Key': 'trip-42' })
        ).json()
      ).operationId,
      other,
    );
    expect(done.status).toBe('SUCCESS');
  });

  it('is read by its traveller and its host, and by no one else', async () => {
    const quoted = await ask(traveller, loft, '2099-12-01', '2099-12-02', 1);
    const done = await book(traveller, quoted.result);
    lastBooking = done.result as string;

    expect((await readBooking(done.result, traveller)).status).toBe(200);
    expect((await readBooking(done.result, host)).status).toBe(200);
    expect((await readBooking(done.result, other)).status).toBe(404);
    expect((await readBooking(done.result)).status).toBe(401);
  });

  it('lists a traveller’s bookings and a listing’s, the most recently made first', async () => {
    const mine = await (await call('GET', '/bookings/mine', undefined, traveller)).json();
    expect(mine.length).toBeGreaterThan(1);
    expect(mine[0].id).toBe(lastBooking);

    const latest = await (await call('GET', `/listings/${loft}/bookings`, undefined, host)).json();
    expect(latest.length).toBeGreaterThan(1);
    expect(latest[0].id).toBe(lastBooking);
    expect((await call('GET', `/listings/${loft}/bookings`, undefined, traveller)).status).toBe(404);
  });
});

describe('a booked night', () => {
  let host: string;
  let traveller: string;
  let porto: string;

  beforeAll(async () => {
    host = await accountWith('ines.host@example.org', ['host']);
    traveller = await accountWith('tomas.traveller@example.org', ['traveller']);
    porto = await listing(host, { city: 'Porto' });
  });

  it('is unavailable in the calendar, out of search, quoted for no one, and cannot be blocked by the host', async () => {
    const quoted = await ask(traveller, porto, '2099-09-10', '2099-09-12', 1);
    expect((await book(traveller, quoted.result)).status).toBe('SUCCESS');

    const calendar = await (
      await call('GET', `/listings/${porto}/calendar?from=2099-09-09&to=2099-09-13`, undefined, traveller)
    ).json();
    expect(calendar.map((night: { date: string; available: boolean }) => [night.date, night.available])).toEqual([
      ['2099-09-09', true],
      ['2099-09-10', false],
      ['2099-09-11', false],
      ['2099-09-12', true],
    ]);

    const found = await (
      await call('GET', '/listings?city=Porto&checkIn=2099-09-10&checkOut=2099-09-12&guests=1', undefined, traveller)
    ).json();
    expect(found.map((listed: { id: string }) => listed.id)).not.toContain(porto);

    const requoted = await ask(traveller, porto, '2099-09-10', '2099-09-11', 1);
    expect(requoted.status).toBe('ERROR');
    expect(requoted.error?.type).toBe('NightsNotBookable');

    const blocked = await command('POST', `/listings/${porto}/block`, { from: '2099-09-10', to: '2099-09-11' }, host);
    expect(blocked.status).toBe('ERROR');
    expect(blocked.error?.type).toBe('NightsTaken');
  });
});
