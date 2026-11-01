import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication, Application } from '../app';

const PASSWORD = 'correct horse';
const DAY_MS = 86_400_000;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  token: string;
}

interface Booking {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: { label: string; for: string; amount: number }[];
  total: number;
  cancellationPolicy: string;
  status: string;
  expiresAt?: string;
}

interface Quote {
  id: string;
  lines: { label: string; for: string; amount: number }[];
  total: number;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-requests-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

async function start(options: { bookingRequestTtlSeconds?: number } = {}): Promise<Application> {
  const app = await createApplication({ databasePath: join(directory, 'openstay.db'), ...options });
  await app.start(0);
  started.push(app);
  return app;
}

function send(
  app: Application,
  method: string,
  path: string,
  body?: unknown,
  token?: string,
  extraHeaders: Record<string, string> = {},
) {
  const headers: Record<string, string> = { ...extraHeaders };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** The date `days` after today, as `YYYY-MM-DD` in UTC. Negative counts go back. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);

/** A published listing of the host, in the booking mode given (`instant` until the host says otherwise). */
async function published(app: Application, owner: Account, mode: 'instant' | 'request' = 'instant'): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  if (mode !== 'instant') {
    const set = await send(app, 'PUT', `/listings/${id}/booking-mode`, { mode }, owner.token);
    expect(set.status).toBe(200);
  }
  return id;
}

/** Asks for a quote for the stay from `from` to `to`, nights from now, and answers its response. */
function ask(app: Application, asker: Account, listingId: string, from = 10, to = 13, guests = 2): Promise<Response> {
  return send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests },
    asker.token,
  );
}

async function quoteOf(app: Application, asker: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const response = await ask(app, asker, listingId, from, to);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function readQuote(app: Application, id: string, viewer: Account): Promise<Quote> {
  const response = await send(app, 'GET', `/quotes/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Quote;
}

/** Books from a quote, with an `Idempotency-Key` header when a key is given. */
function book(app: Application, booker: Account, quoteId: string, key?: string): Promise<Response> {
  return send(app, 'POST', '/bookings', { quoteId }, booker.token, key === undefined ? {} : { 'idempotency-key': key });
}

/** Books the stay from `from` to `to` and answers the booking's id, expecting it to be made. */
async function bookingOf(app: Application, booker: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const quoteId = await quoteOf(app, booker, listingId, from, to);
  const response = await book(app, booker, quoteId);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function readBooking(app: Application, id: string, viewer: Account): Promise<Booking> {
  const response = await send(app, 'GET', `/bookings/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Booking;
}

function decide(app: Application, id: string, decider: Account, outcome: 'accept' | 'decline'): Promise<Response> {
  return send(app, 'POST', `/bookings/${id}/${outcome}`, undefined, decider.token);
}

async function calendarOf(app: Application, listingId: string, from: number, to: number) {
  const response = await send(
    app,
    'GET',
    `/listings/${listingId}/calendar?from=${daysFromToday(from)}&to=${daysFromToday(to)}`,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as { date: string; available: boolean }[];
}

async function searchFinds(app: Application, listingId: string, from: number, to: number): Promise<boolean> {
  const response = await send(
    app,
    'GET',
    `/listings?city=Lisbon&guests=2&checkIn=${daysFromToday(from)}&checkOut=${daysFromToday(to)}`,
  );
  return ((await response.json()) as { id: string }[]).some(found => found.id === listingId);
}

describe('a request in request mode', () => {
  it('is made, not confirmed: it reads as requested, with its expiry a day away, and the lines of its quote', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const quoteId = await quoteOf(app, guest, listingId);
    const quote = await readQuote(app, quoteId, guest);

    const response = await book(app, guest, quoteId);
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };

    const booking = await readBooking(app, id, guest);
    expect(booking.status).toBe('requested');
    expect(booking.lines).toEqual(quote.lines);
    expect(booking.total).toBe(quote.total);
    const untilExpiry = Date.parse(booking.expiresAt!) - Date.now();
    expect(untilExpiry).toBeGreaterThan(86_400_000 - 10_000);
    expect(untilExpiry).toBeLessThanOrEqual(86_400_000);
  });

  it('expires after BOOKING_REQUEST_TTL_SECONDS when that is set, and the request reads its expiry from it', async () => {
    const previous = process.env.BOOKING_REQUEST_TTL_SECONDS;
    process.env.BOOKING_REQUEST_TTL_SECONDS = '3600';
    try {
      const app = await createApplication({ databasePath: join(directory, 'openstay.db') });
      await app.start(0);
      started.push(app);
      const owner = await host(app);
      const guest = await traveller(app);
      const listingId = await published(app, owner, 'request');
      const id = await bookingOf(app, guest, listingId);

      const untilExpiry = Date.parse((await readBooking(app, id, guest)).expiresAt!) - Date.now();
      expect(untilExpiry).toBeGreaterThan(3_600_000 - 10_000);
      expect(untilExpiry).toBeLessThanOrEqual(3_600_000);
    } finally {
      if (previous === undefined) delete process.env.BOOKING_REQUEST_TTL_SECONDS;
      else process.env.BOOKING_REQUEST_TTL_SECONDS = previous;
    }
  });

  it('refuses a request time that is not a whole number of seconds, at least 1, when the application starts', async () => {
    await expect(
      createApplication({ databasePath: join(directory, 'openstay.db'), bookingRequestTtlSeconds: 0 }),
    ).rejects.toThrow('BOOKING_REQUEST_TTL_SECONDS is a whole number of seconds, at least 1');
  });

  it('holds its nights: nobody can quote or book them, the host cannot block them, and search leaves the listing out', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app, 'guest@example.com');
    const other = await traveller(app, 'other@example.com');
    const listingId = await published(app, owner, 'request');
    const earlierQuote = await quoteOf(app, other, listingId);
    await bookingOf(app, guest, listingId);

    expect((await calendarOf(app, listingId, 10, 13)).map(day => day.available)).toEqual([false, false, false]);
    expect(await searchFinds(app, listingId, 10, 13)).toBe(false);
    expect((await ask(app, other, listingId, 11, 14)).status).toBe(409);
    expect((await book(app, other, earlierQuote)).status).toBe(409);
    const blocked = await send(
      app,
      'POST',
      `/listings/${listingId}/block`,
      { from: daysFromToday(11), to: daysFromToday(12) },
      owner.token,
    );
    expect(blocked.status).toBe(409);
  });

  it('takes its nights from a quote made before it: that quote cannot be booked once the nights are held', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app, 'guest@example.com');
    const other = await traveller(app, 'other@example.com');
    const listingId = await published(app, owner, 'request');
    const overlapping = await quoteOf(app, other, listingId, 12, 14);
    await bookingOf(app, guest, listingId);

    expect((await book(app, other, overlapping)).status).toBe(409);
  });
});

describe('the host decides', () => {
  it('accepting confirms the stay, which keeps its nights and loses its expiry', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const id = await bookingOf(app, guest, listingId);

    const response = await decide(app, id, owner, 'accept');
    expect(response.status).toBe(200);
    const accepted = (await response.json()) as Booking;
    expect(accepted.status).toBe('confirmed');
    expect(accepted.expiresAt).toBeUndefined();

    expect((await readBooking(app, id, guest)).status).toBe('confirmed');
    expect((await calendarOf(app, listingId, 10, 13)).map(day => day.available)).toEqual([false, false, false]);
  });

  it('declining declines it, and its nights are free again: found by search, quotable, bookable and blockable', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app, 'guest@example.com');
    const next = await traveller(app, 'next@example.com');
    const listingId = await published(app, owner, 'request');
    const id = await bookingOf(app, guest, listingId);

    const response = await decide(app, id, owner, 'decline');
    expect(response.status).toBe(200);
    expect(((await response.json()) as Booking).status).toBe('declined');
    expect((await readBooking(app, id, guest)).status).toBe('declined');

    expect((await calendarOf(app, listingId, 10, 13)).map(day => day.available)).toEqual([true, true, true]);
    expect(await searchFinds(app, listingId, 10, 13)).toBe(true);
    const blocked = await send(
      app,
      'POST',
      `/listings/${listingId}/block`,
      { from: daysFromToday(10), to: daysFromToday(11) },
      owner.token,
    );
    expect(blocked.status).toBe(200);
    expect((await book(app, next, await quoteOf(app, next, listingId, 11, 13))).status).toBe(201);
  });

  it('is decided only by the host of the listing: the traveller and a stranger cannot accept or decline', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app, 'guest@example.com');
    const stranger = await traveller(app, 'stranger@example.com');
    const listingId = await published(app, owner, 'request');
    const id = await bookingOf(app, guest, listingId);

    expect((await decide(app, id, guest, 'accept')).status).toBe(403);
    expect((await decide(app, id, guest, 'decline')).status).toBe(403);
    expect((await decide(app, id, stranger, 'accept')).status).toBe(404);
    expect((await decide(app, 'no-such-booking', owner, 'accept')).status).toBe(404);
    expect((await send(app, 'POST', `/bookings/${id}/accept`)).status).toBe(401);
    expect((await readBooking(app, id, guest)).status).toBe('requested');
  });

  it('decides a request once: a decided request cannot be decided again', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const accepted = await bookingOf(app, guest, listingId, 10, 13);
    const declined = await bookingOf(app, guest, listingId, 20, 22);

    expect((await decide(app, accepted, owner, 'accept')).status).toBe(200);
    expect((await decide(app, accepted, owner, 'accept')).status).toBe(409);
    expect((await decide(app, accepted, owner, 'decline')).status).toBe(409);
    expect((await readBooking(app, accepted, guest)).status).toBe('confirmed');

    expect((await decide(app, declined, owner, 'decline')).status).toBe(200);
    const again = await decide(app, declined, owner, 'accept');
    expect(again.status).toBe(409);
    expect((await readBooking(app, declined, guest)).status).toBe('declined');
  });
});

describe('a request expires', () => {
  it('when the host has not decided within the time, and then reads as expired with its nights free, before anyone acts', async () => {
    const app = await start({ bookingRequestTtlSeconds: 1 });
    const owner = await host(app);
    const guest = await traveller(app, 'guest@example.com');
    const next = await traveller(app, 'next@example.com');
    const listingId = await published(app, owner, 'request');
    const id = await bookingOf(app, guest, listingId);

    await new Promise(resolve => setTimeout(resolve, 1100));

    const booking = await readBooking(app, id, guest);
    expect(booking.status).toBe('expired');
    expect(booking.expiresAt).toBeUndefined();
    expect((await readBooking(app, id, owner)).status).toBe('expired');
    expect((await calendarOf(app, listingId, 10, 13)).map(day => day.available)).toEqual([true, true, true]);
    expect(await searchFinds(app, listingId, 10, 13)).toBe(true);
    const blocked = await send(
      app,
      'POST',
      `/listings/${listingId}/block`,
      { from: daysFromToday(10), to: daysFromToday(11) },
      owner.token,
    );
    expect(blocked.status).toBe(200);
    expect((await book(app, next, await quoteOf(app, next, listingId, 11, 13))).status).toBe(201);
  });

  it('is refused acceptance and declining once expired', async () => {
    const app = await start({ bookingRequestTtlSeconds: 1 });
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const id = await bookingOf(app, guest, listingId);

    await new Promise(resolve => setTimeout(resolve, 1100));

    const accepted = await decide(app, id, owner, 'accept');
    expect(accepted.status).toBe(409);
    expect(((await accepted.json()) as { message: string }).message).toBe('the request has expired');
    expect((await decide(app, id, owner, 'decline')).status).toBe(409);
    expect((await readBooking(app, id, guest)).status).toBe('expired');
  });

  it('lets another traveller book the nights of an expired request, and the expired request stays expired', async () => {
    const app = await start({ bookingRequestTtlSeconds: 1 });
    const owner = await host(app);
    const guest = await traveller(app, 'guest@example.com');
    const next = await traveller(app, 'next@example.com');
    const listingId = await published(app, owner, 'request');
    const id = await bookingOf(app, guest, listingId);

    await new Promise(resolve => setTimeout(resolve, 1100));
    const nextId = await bookingOf(app, next, listingId);

    expect(nextId).not.toBe(id);
    expect((await readBooking(app, nextId, next)).status).toBe('requested');
    expect((await readBooking(app, id, guest)).status).toBe('expired');
    expect((await calendarOf(app, listingId, 10, 13)).map(day => day.available)).toEqual([false, false, false]);
  });

  it('is listed as expired among the listing’s bookings, and the traveller’s own', async () => {
    const app = await start({ bookingRequestTtlSeconds: 1 });
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const id = await bookingOf(app, guest, listingId);

    await new Promise(resolve => setTimeout(resolve, 1100));

    const ofListing = (await (
      await send(app, 'GET', `/listings/${listingId}/bookings`, undefined, owner.token)
    ).json()) as Booking[];
    expect(ofListing.map(booking => [booking.id, booking.status])).toEqual([[id, 'expired']]);
    const mine = (await (await send(app, 'GET', '/bookings/mine', undefined, guest.token)).json()) as Booking[];
    expect(mine.map(booking => booking.status)).toEqual(['expired']);
  });
});

describe('the mode when a booking is made', () => {
  it('keeps a request a request when the listing changes to instant, and a confirmed stay confirmed when it changes to request', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app, 'guest@example.com');
    const second = await traveller(app, 'second@example.com');
    const listingId = await published(app, owner, 'request');
    const requested = await bookingOf(app, guest, listingId, 10, 13);

    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'instant' }, owner.token)).status,
    ).toBe(200);
    expect((await readBooking(app, requested, guest)).status).toBe('requested');
    expect((await decide(app, requested, owner, 'accept')).status).toBe(200);

    const instant = await bookingOf(app, second, listingId, 20, 22);
    expect((await readBooking(app, instant, second)).status).toBe('confirmed');
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, owner.token)).status,
    ).toBe(200);
    expect((await readBooking(app, instant, second)).status).toBe('confirmed');
  });

  it('makes a booking in request mode a request even when the listing turns to instant afterwards', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const id = await bookingOf(app, guest, listingId);

    await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'instant' }, owner.token);
    expect((await readBooking(app, id, guest)).status).toBe('requested');
  });

  it('answers the request an earlier request with the same key made, and makes no new one', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const quoteId = await quoteOf(app, guest, listingId);

    const made = await book(app, guest, quoteId, 'trip-to-lisbon');
    expect(made.status).toBe(201);
    const { id } = (await made.json()) as { id: string };
    const again = await book(app, guest, quoteId, 'trip-to-lisbon');
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ id });
    expect((await readBooking(app, id, guest)).status).toBe('requested');
  });

  it('shows the host the requests on the listing, the most recently made first, with their status', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const first = await bookingOf(app, guest, listingId, 10, 13);
    const second = await bookingOf(app, guest, listingId, 20, 22);
    expect((await decide(app, first, owner, 'decline')).status).toBe(200);

    const listed = (await (
      await send(app, 'GET', `/listings/${listingId}/bookings`, undefined, owner.token)
    ).json()) as Booking[];
    expect(listed.map(booking => [booking.id, booking.status])).toEqual([
      [second, 'requested'],
      [first, 'declined'],
    ]);
    expect(listed[0].expiresAt).toBeDefined();
    expect(listed[1].expiresAt).toBeUndefined();
  });
});
