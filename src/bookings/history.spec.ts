import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

interface Event {
  status: string;
  by: string | null;
  at: string;
}

const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'flexible',
};

const DAY_MS = 86_400_000;

/** The date `days` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
function daysFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

describe('a booking’s history', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-history-'));
    databasePath = join(folder, 'openstay.db');
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  async function start(): Promise<Application> {
    app = await createApplication({ databasePath });
    await app.start(0);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token, headers = {} }: { body?: unknown; token?: string; headers?: Record<string, string> } = {},
  ): Promise<Reply> {
    const sent: Record<string, string> = { ...headers };
    if (body !== undefined) {
      sent['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      sent.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers: sent,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  let accountCount = 0;
  /** Creates and signs in an account with `roles`, and returns its id and token. */
  async function accountWith(roles: string[]): Promise<{ id: string; token: string }> {
    const email = `history${++accountCount}@example.com`;
    const created = await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } });
    expect(created.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return { id: created.body.id as string, token: signedIn.body.token as string };
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  /** Creates a listing for `token`, publishes it, sets its booking mode, and returns its id. */
  async function listingIn(token: string, mode: 'instant' | 'request'): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    const id = created.body.id as string;
    await request('POST', `/listings/${id}/publish`, { token });
    expect((await request('PUT', `/listings/${id}/booking-mode`, { token, body: { mode } })).status).toBe(200);
    return id;
  }

  const stay = (listingId: string, startsIn = 10) => ({
    listingId,
    checkIn: daysFromToday(startsIn),
    checkOut: daysFromToday(startsIn + 2),
    guests: 2,
  });

  async function quoteFor(token: string, listingId: string, startsIn?: number): Promise<string> {
    const asked = await request('POST', '/quotes', { token, body: stay(listingId, startsIn) });
    expect(asked.status).toBe(201);
    return asked.body.id as string;
  }

  /** Books a stay for `token` and returns the booking's id, which must be given (201). */
  async function bookedStay(token: string, listingId: string, startsIn?: number): Promise<string> {
    const booked = await request('POST', '/bookings', {
      token,
      body: { quoteId: await quoteFor(token, listingId, startsIn) },
    });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  /** Moves a waiting request’s time into the past, as if its host had not decided in time. Returns that time. */
  function lapse(bookingId: string): string {
    const at = new Date(Date.now() - 60_000).toISOString();
    const database = new DatabaseSync(databasePath);
    try {
      database.prepare('UPDATE bookings SET expires_at = ? WHERE id = ?').run(at, bookingId);
    } finally {
      database.close();
    }
    return at;
  }

  async function historyOf(token: string, id: string): Promise<Event[]> {
    const reply = await request('GET', `/bookings/${id}/history`, { token });
    expect(reply.status).toBe(200);
    return reply.body as Event[];
  }

  it('gives an instant booking one entry, confirmed, made by nobody', async () => {
    await start();
    const listing = await listingIn((await host()).token, 'instant');
    const token = await traveller();
    const id = await bookedStay(token.token, listing);

    const history = await historyOf(token.token, id);

    expect(history).toEqual([{ status: 'confirmed', by: null, at: expect.any(String) }]);
    expect(Date.parse(history[0].at)).not.toBeNaN();
  });

  it('starts a request as requested, made by its traveller, and then records the host’s decision after it, oldest first', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'request');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);
    expect(await historyOf(travellerAccount.token, id)).toEqual([
      { status: 'requested', by: travellerAccount.id, at: expect.any(String) },
    ]);

    expect((await request('POST', `/bookings/${id}/accept`, { token: hostAccount.token })).status).toBe(200);

    const history = await historyOf(hostAccount.token, id);
    expect(history.map(event => [event.status, event.by])).toEqual([
      ['requested', travellerAccount.id],
      ['confirmed', hostAccount.id],
    ]);
    expect(Date.parse(history[0].at)).toBeLessThanOrEqual(Date.parse(history[1].at));
  });

  it('records a decline as declined, made by the host', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'request');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);

    expect((await request('POST', `/bookings/${id}/decline`, { token: hostAccount.token })).status).toBe(200);

    const history = await historyOf(travellerAccount.token, id);
    expect(history.map(event => [event.status, event.by])).toEqual([
      ['requested', travellerAccount.id],
      ['declined', hostAccount.id],
    ]);
  });

  it('records a request nobody decided in time as expired, made by nobody, dated when it lapsed', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'request');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);
    const lapsedAt = lapse(id);

    const history = await historyOf(hostAccount.token, id);

    expect(history).toEqual([
      { status: 'requested', by: travellerAccount.id, at: expect.any(String) },
      { status: 'expired', by: null, at: lapsedAt },
    ]);
  });

  it('keeps an expiry once, however often the history is read or the calendar is read in between', async () => {
    await start();
    const listing = await listingIn((await host()).token, 'request');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);
    lapse(id);

    await historyOf(travellerAccount.token, id);
    await request('GET', `/listings/${listing}/calendar?from=${daysFromToday(10)}&to=${daysFromToday(12)}`);
    const history = await historyOf(travellerAccount.token, id);

    expect(history.map(event => event.status)).toEqual(['requested', 'expired']);
  });

  it('records a cancellation by the traveller as cancelled by the traveller, at the time it was cancelled', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'instant');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);

    const cancelled = await request('POST', `/bookings/${id}/cancel`, { token: travellerAccount.token });

    const history = await historyOf(travellerAccount.token, id);
    expect(history).toEqual([
      { status: 'confirmed', by: null, at: expect.any(String) },
      { status: 'cancelled', by: travellerAccount.id, at: cancelled.body.cancellation.at },
    ]);
  });

  it('records a cancellation by the host as cancelled by the host', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'instant');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);

    await request('POST', `/bookings/${id}/cancel`, { token: hostAccount.token });

    const history = await historyOf(hostAccount.token, id);
    expect(history.map(event => [event.status, event.by])).toEqual([
      ['confirmed', null],
      ['cancelled', hostAccount.id],
    ]);
  });

  it('lets the traveller and the host of a booking read its history, and refuses anyone else with 404 and no one signed in with 401', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'instant');
    const travellerAccount = await traveller();
    const id = await bookedStay(travellerAccount.token, listing);

    expect((await request('GET', `/bookings/${id}/history`, { token: travellerAccount.token })).status).toBe(200);
    expect((await request('GET', `/bookings/${id}/history`, { token: hostAccount.token })).status).toBe(200);
    const stranger = await traveller();
    expect((await request('GET', `/bookings/${id}/history`, { token: stranger.token })).status).toBe(404);
    expect((await request('GET', `/bookings/${id}/history`)).status).toBe(401);
    expect((await request('GET', `/bookings/${id}/history`, { token: 'not-a-token' })).status).toBe(401);
  });

  it('answers 404 for the history of a booking that does not exist', async () => {
    await start();
    const token = await traveller();

    expect((await request('GET', '/bookings/no-such-booking/history', { token: token.token })).status).toBe(404);
  });

  it('adds no entry for a refused decision, nor for a booking retried with the same idempotency key', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'request');
    const travellerAccount = await traveller();
    const quoteId = await quoteFor(travellerAccount.token, listing);
    const first = await request('POST', '/bookings', {
      token: travellerAccount.token,
      body: { quoteId },
      headers: { 'idempotency-key': 'trip-1' },
    });
    const retried = await request('POST', '/bookings', {
      token: travellerAccount.token,
      body: { quoteId },
      headers: { 'idempotency-key': 'trip-1' },
    });
    expect(retried.body.id).toBe(first.body.id);
    expect((await request('POST', `/bookings/${first.body.id}/accept`, { token: hostAccount.token })).status).toBe(200);
    expect((await request('POST', `/bookings/${first.body.id}/decline`, { token: hostAccount.token })).status).toBe(
      409,
    );

    const history = await historyOf(hostAccount.token, first.body.id);
    expect(history.map(event => event.status)).toEqual(['requested', 'confirmed']);
  });

  it('keeps each booking’s history apart from the others’', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'instant');
    const travellerAccount = await traveller();
    const first = await bookedStay(travellerAccount.token, listing, 10);
    const second = await bookedStay(travellerAccount.token, listing, 20);
    await request('POST', `/bookings/${second}/cancel`, { token: travellerAccount.token });

    expect((await historyOf(travellerAccount.token, first)).map(event => event.status)).toEqual(['confirmed']);
    expect((await historyOf(travellerAccount.token, second)).map(event => event.status)).toEqual([
      'confirmed',
      'cancelled',
    ]);
  });
});
