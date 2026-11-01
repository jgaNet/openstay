import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

interface Entry {
  status: string;
  by: string | null;
  at: string;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-history-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

const databasePath = () => join(directory, 'openstay.db');

async function start(): Promise<Application> {
  const app = await createApplication({ databasePath: databasePath() });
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

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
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
    expect((await send(app, 'PUT', `/listings/${id}/booking-mode`, { mode }, owner.token)).status).toBe(200);
  }
  return id;
}

/** Books the stay from `from` to `to`, nights from now, and answers the booking's id, expecting it to be made. */
async function bookingOf(
  app: Application,
  booker: Account,
  listingId: string,
  from = 10,
  to = 13,
  idempotencyKey?: string,
): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    booker.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const headers: Record<string, string> = idempotencyKey === undefined ? {} : { 'Idempotency-Key': idempotencyKey };
  const response = await send(app, 'POST', '/bookings', { quoteId }, booker.token, headers);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function historyOf(app: Application, id: string, viewer: Account): Promise<Entry[]> {
  const response = await send(app, 'GET', `/bookings/${id}/history`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Entry[];
}

/** Sends an action on a booking (`accept`, `decline` or `cancel`) as `actor`, and answers the response. */
function act(app: Application, id: string, action: 'accept' | 'decline' | 'cancel', actor: Account): Promise<Response> {
  return send(app, 'POST', `/bookings/${id}/${action}`, undefined, actor.token);
}

/** Moves a request's expiry to the past in the shared database, as time would, and answers that time. */
function expireInDatabase(id: string): string {
  const expiredAt = new Date(Date.now() - 3_600_000).toISOString();
  const database = new DatabaseSync(databasePath());
  database.prepare('UPDATE bookings SET expires_at = ? WHERE id = ?').run(expiredAt, id);
  database.close();
  return expiredAt;
}

describe('the history of a booking', () => {
  it('has one entry for a booking confirmed at once: confirmed, made by nobody, at the time it was made', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);

    const before = Date.now();
    const id = await bookingOf(app, guest, listingId);
    const history = await historyOf(app, id, guest);

    expect(history).toHaveLength(1);
    expect(history[0]).toEqual({ status: 'confirmed', by: null, at: expect.any(String) });
    expect(Date.parse(history[0].at)).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(history[0].at)).toBeLessThanOrEqual(Date.now());
  });

  it('starts a request with requested, made by its traveller', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');

    const id = await bookingOf(app, guest, listingId);
    expect(await historyOf(app, id, guest)).toEqual([{ status: 'requested', by: guest.id, at: expect.any(String) }]);
  });

  it('adds confirmed, made by the host, when the host accepts a request: the oldest change first', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const id = await bookingOf(app, guest, listingId);

    expect((await act(app, id, 'accept', owner)).status).toBe(200);
    const history = await historyOf(app, id, owner);

    expect(history.map(entry => [entry.status, entry.by])).toEqual([
      ['requested', guest.id],
      ['confirmed', owner.id],
    ]);
    expect(Date.parse(history[0].at)).toBeLessThanOrEqual(Date.parse(history[1].at));
  });

  it('adds declined, made by the host, when the host declines a request', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const id = await bookingOf(app, guest, listingId);

    expect((await act(app, id, 'decline', owner)).status).toBe(200);
    expect((await historyOf(app, id, guest)).map(entry => [entry.status, entry.by])).toEqual([
      ['requested', guest.id],
      ['declined', owner.id],
    ]);
  });

  it('adds expired, made by nobody, at the moment the request expired, when no one decides it', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const id = await bookingOf(app, guest, listingId);
    const expiredAt = expireInDatabase(id);

    expect(await historyOf(app, id, guest)).toEqual([
      { status: 'requested', by: guest.id, at: expect.any(String) },
      { status: 'expired', by: null, at: expiredAt },
    ]);
  });

  it('writes an expiry once, however often the history is read', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const id = await bookingOf(app, guest, listingId);
    expireInDatabase(id);

    expect(await historyOf(app, id, guest)).toHaveLength(2);
    expect(await historyOf(app, id, owner)).toHaveLength(2);
    expect(await historyOf(app, id, guest)).toHaveLength(2);
  });

  it('adds cancelled, made by whoever cancelled a confirmed stay', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const byTraveller = await bookingOf(app, guest, listingId, 10, 13);
    const byHost = await bookingOf(app, guest, listingId, 20, 23);

    expect((await act(app, byTraveller, 'cancel', guest)).status).toBe(200);
    expect((await act(app, byHost, 'cancel', owner)).status).toBe(200);

    expect((await historyOf(app, byTraveller, guest)).map(entry => [entry.status, entry.by])).toEqual([
      ['confirmed', null],
      ['cancelled', guest.id],
    ]);
    expect((await historyOf(app, byHost, owner)).map(entry => [entry.status, entry.by])).toEqual([
      ['confirmed', null],
      ['cancelled', owner.id],
    ]);
  });

  it('does not change when a booking is repeated with the same Idempotency-Key, nor when a decision is refused', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const id = await bookingOf(app, guest, listingId, 10, 13, 'trip-1');
    expect((await act(app, id, 'decline', owner)).status).toBe(200);
    const before = await historyOf(app, id, guest);

    expect((await act(app, id, 'accept', owner)).status).toBe(409);
    // The same key answers the booking it made before, and makes no new entry.
    const repeat = await send(app, 'POST', '/bookings', { quoteId: 'any' }, guest.token, {
      'Idempotency-Key': 'trip-1',
    });
    expect(repeat.status).toBe(200);
    expect(await repeat.json()).toEqual({ id });
    expect(await historyOf(app, id, guest)).toEqual(before);
  });

  it('is read by its traveller and its host, and by nobody else: a stranger and an unknown id get a 404', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const stranger = await traveller(app, 'stranger@example.com');
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId);

    expect(await historyOf(app, id, owner)).toHaveLength(1);
    expect((await send(app, 'GET', `/bookings/${id}/history`, undefined, stranger.token)).status).toBe(404);
    expect((await send(app, 'GET', '/bookings/not-a-booking/history', undefined, guest.token)).status).toBe(404);
  });

  it('refuses without a signed-in account', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId);

    expect((await send(app, 'GET', `/bookings/${id}/history`)).status).toBe(401);
  });

  it('gives a booking made before the history was kept one entry: the state it was in', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const instant = await published(app, owner, 'instant');
    const requests = await published(app, owner, 'request');
    const confirmed = await bookingOf(app, guest, instant, 10, 13);
    const waiting = await bookingOf(app, guest, requests, 20, 23);
    const declined = await bookingOf(app, guest, requests, 30, 33);
    expect((await act(app, declined, 'decline', owner)).status).toBe(200);
    const cancelled = await bookingOf(app, guest, instant, 40, 43);
    expect((await act(app, cancelled, 'cancel', guest)).status).toBe(200);
    await app.stop();
    started.splice(started.indexOf(app), 1);

    // A database written before histories were kept: no entries at all, only the bookings themselves.
    const database = new DatabaseSync(databasePath());
    database.exec('DELETE FROM booking_history');
    database.close();

    const reopened = await start();
    expect(await historyOf(reopened, confirmed, guest)).toEqual([
      { status: 'confirmed', by: null, at: expect.any(String) },
    ]);
    expect(await historyOf(reopened, waiting, guest)).toEqual([
      { status: 'requested', by: guest.id, at: expect.any(String) },
    ]);
    expect(await historyOf(reopened, declined, guest)).toEqual([
      { status: 'declined', by: owner.id, at: expect.any(String) },
    ]);
    expect(await historyOf(reopened, cancelled, guest)).toEqual([
      { status: 'cancelled', by: guest.id, at: expect.any(String) },
    ]);
  });
});
