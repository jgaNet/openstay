import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
type Body = any;
interface Reply {
  status: number;
  body: Body;
}
interface Signed {
  id: string;
  token: string;
}

const PASSWORD = 'correct horse';
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** `YYYY-MM-DD` for the day `days` after today, in UTC. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Waits past a request's time when it lasts one second. */
const pastOneSecond = () => new Promise(resolve => setTimeout(resolve, 1100));

/** Sends a request to `on`, the server it is addressed to, and reads its JSON answer. */
async function call(on: Application, method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (token !== undefined) {
    headers.authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${on.address}/${on.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

async function signInAt(on: Application, email: string, roles: string[]): Promise<Signed> {
  await call(on, 'POST', '/accounts', { email, password: PASSWORD, roles });
  const login = await call(on, 'POST', '/accounts/login', { email, password: PASSWORD });
  const me = await call(on, 'GET', '/accounts/me', undefined, login.body.token);
  return { id: me.body.id, token: login.body.token };
}

async function start(options: { databasePath?: string; bookingRequestTtlSeconds?: number } = {}): Promise<Application> {
  const started = await createApplication({ databasePath: ':memory:', ...options });
  await started.start(0);
  return started;
}

describe("a booking's history", () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;
  let otherTraveller: Signed;

  const send = (method: string, path: string, body?: unknown, token?: string) => call(app, method, path, body, token);

  /** A published listing of the host's, in `mode`. */
  async function listing(mode: 'instant' | 'request' = 'instant'): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 300 }, host.token);
    await send('PUT', `/listings/${id}/booking-mode`, { mode }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  /** A booking of the traveller's for `nights` nights from `daysAhead` days from today; the id it was made under. */
  async function bookingOn(listingId: string, nights = 3, daysAhead = 10): Promise<string> {
    const quote = await send(
      'POST',
      '/quotes',
      {
        listingId,
        checkIn: dayFromToday(daysAhead),
        checkOut: dayFromToday(daysAhead + nights),
        guests: 1,
      },
      traveller.token,
    );
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
    expect(booked.status).toBe(201);
    return booked.body.id;
  }

  const historyOf = (id: string, token = traveller.token) => send('GET', `/bookings/${id}/history`, undefined, token);

  beforeEach(async () => {
    app = await start();
    host = await signInAt(app, 'host@example.com', ['host']);
    otherHost = await signInAt(app, 'other@example.com', ['host']);
    traveller = await signInAt(app, 'traveller@example.com', ['traveller']);
    otherTraveller = await signInAt(app, 'someone@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  it('starts a stay confirmed at once with one entry, confirmed, made by nobody', async () => {
    const id = await bookingOn(await listing('instant'));
    const read = await historyOf(id);
    expect(read.status).toBe(200);
    expect(read.body).toEqual([{ status: 'confirmed', by: null, at: expect.any(String) }]);
    expect(Number.isNaN(Date.parse(read.body[0].at))).toBe(false);
  });

  it('starts a request with requested, made by its traveller', async () => {
    const id = await bookingOn(await listing('request'));
    expect((await historyOf(id)).body).toEqual([{ status: 'requested', by: traveller.id, at: expect.any(String) }]);
  });

  it('adds confirmed, made by the host, when the host accepts a request', async () => {
    const id = await bookingOn(await listing('request'));
    expect((await send('POST', `/bookings/${id}/accept`, undefined, host.token)).status).toBe(200);
    expect((await historyOf(id)).body).toEqual([
      { status: 'requested', by: traveller.id, at: expect.any(String) },
      { status: 'confirmed', by: host.id, at: expect.any(String) },
    ]);
  });

  it('adds declined, made by the host, when the host declines a request', async () => {
    const id = await bookingOn(await listing('request'));
    expect((await send('POST', `/bookings/${id}/decline`, undefined, host.token)).status).toBe(200);
    expect((await historyOf(id)).body).toEqual([
      { status: 'requested', by: traveller.id, at: expect.any(String) },
      { status: 'declined', by: host.id, at: expect.any(String) },
    ]);
  });

  it('adds cancelled, made by the traveller who cancelled, dated at the cancellation', async () => {
    const id = await bookingOn(await listing('instant'));
    const cancelled = (await send('POST', `/bookings/${id}/cancel`, undefined, traveller.token)).body;
    expect((await historyOf(id)).body).toEqual([
      { status: 'confirmed', by: null, at: expect.any(String) },
      { status: 'cancelled', by: traveller.id, at: cancelled.cancellation.at },
    ]);
  });

  it('adds cancelled, made by the host who cancelled, when the host cancels', async () => {
    const id = await bookingOn(await listing('instant'));
    await send('POST', `/bookings/${id}/cancel`, undefined, host.token);
    const entries = (await historyOf(id)).body;
    expect(entries.map((entry: { status: string }) => entry.status)).toEqual(['confirmed', 'cancelled']);
    expect(entries[1].by).toBe(host.id);
  });

  it('adds expired, made by nobody and dated at its expiry, when the host does not decide in time', async () => {
    const expiring = await start({ databasePath: ':memory:', bookingRequestTtlSeconds: 1 });
    try {
      const travellerAt = await signInAt(expiring, 'late@example.com', ['traveller']);
      const hostAt = await signInAt(expiring, 'slow@example.com', ['host']);
      const listingId = (await call(expiring, 'POST', '/listings', description, hostAt.token)).body.id;
      await call(expiring, 'PUT', `/listings/${listingId}/tourist-tax`, { perGuestPerNight: 300 }, hostAt.token);
      await call(expiring, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, hostAt.token);
      await call(expiring, 'POST', `/listings/${listingId}/publish`, undefined, hostAt.token);
      const quote = await call(
        expiring,
        'POST',
        '/quotes',
        { listingId, checkIn: dayFromToday(10), checkOut: dayFromToday(13), guests: 1 },
        travellerAt.token,
      );
      const id = (await call(expiring, 'POST', '/bookings', { quoteId: quote.body.id }, travellerAt.token)).body.id;
      const { expiresAt } = (await call(expiring, 'GET', `/bookings/${id}`, undefined, travellerAt.token)).body;

      await pastOneSecond();
      const read = await call(expiring, 'GET', `/bookings/${id}/history`, undefined, travellerAt.token);
      expect(read.body).toEqual([
        { status: 'requested', by: travellerAt.id, at: expect.any(String) },
        { status: 'expired', by: null, at: expiresAt },
      ]);
    } finally {
      await expiring.stop();
    }
  });

  it('keeps the entries oldest first, in the order the changes were made', async () => {
    const id = await bookingOn(await listing('request'));
    await send('POST', `/bookings/${id}/accept`, undefined, host.token);
    await send('POST', `/bookings/${id}/cancel`, undefined, host.token);
    const entries = (await historyOf(id)).body;
    expect(entries.map((entry: { status: string }) => entry.status)).toEqual(['requested', 'confirmed', 'cancelled']);
    expect(entries.map((entry: { by: string | null }) => entry.by)).toEqual([traveller.id, host.id, host.id]);
    const times = entries.map((entry: { at: string }) => Date.parse(entry.at));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('is read by the traveller and by the host of the listing, and is not read by anyone else', async () => {
    const id = await bookingOn(await listing('instant'));
    expect((await historyOf(id, traveller.token)).status).toBe(200);
    expect((await historyOf(id, host.token)).status).toBe(200);
    expect((await historyOf(id, otherTraveller.token)).status).toBe(404);
    expect((await historyOf(id, otherHost.token)).status).toBe(404);
    expect((await send('GET', `/bookings/${id}/history`)).status).toBe(401);
  });

  it('answers 404 for a booking that does not exist', async () => {
    expect((await historyOf('no-such-booking')).status).toBe(404);
  });

  it('adds no entry for a change that is refused', async () => {
    const id = await bookingOn(await listing('request'));
    await send('POST', `/bookings/${id}/accept`, undefined, host.token);
    expect((await send('POST', `/bookings/${id}/accept`, undefined, host.token)).status).toBe(409);
    expect((await send('POST', `/bookings/${id}/decline`, undefined, traveller.token)).status).toBe(403);
    expect((await send('POST', `/bookings/${id}/cancel`, undefined, otherHost.token)).status).toBe(404);
    expect((await historyOf(id)).body.map((entry: { status: string }) => entry.status)).toEqual([
      'requested',
      'confirmed',
    ]);
  });
});

describe("a booking's history made before it was kept", () => {
  let directory: string;
  let databasePath: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'openstay-history-'));
    databasePath = join(directory, 'openstay.db');
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  /** Drops the history table, as a database made before there was one has it: its bookings have no entries. */
  function forgetHistory(): void {
    const raw = new DatabaseSync(databasePath);
    raw.exec('DROP TABLE booking_history');
    raw.close();
  }

  it('starts each booking from the state it is in, made by whoever the booking records as having made it', async () => {
    const first = await start({ databasePath });
    const host = await signInAt(first, 'host@example.com', ['host']);
    const traveller = await signInAt(first, 'traveller@example.com', ['traveller']);
    const send = (method: string, path: string, body?: unknown, token?: string) =>
      call(first, method, path, body, token);

    const listingId = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${listingId}/tourist-tax`, { perGuestPerNight: 300 }, host.token);
    await send('POST', `/listings/${listingId}/publish`, undefined, host.token);
    const stayAt = async (mode: 'instant' | 'request', from: number) => {
      await send('PUT', `/listings/${listingId}/booking-mode`, { mode }, host.token);
      const quote = await send(
        'POST',
        '/quotes',
        { listingId, checkIn: dayFromToday(from), checkOut: dayFromToday(from + 2), guests: 1 },
        traveller.token,
      );
      return (await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token)).body.id as string;
    };
    const instant = await stayAt('instant', 10);
    const cancelled = await stayAt('instant', 20);
    const requested = await stayAt('request', 30);
    const accepted = await stayAt('request', 40);
    const declined = await stayAt('request', 50);
    await send('POST', `/bookings/${accepted}/accept`, undefined, host.token);
    await send('POST', `/bookings/${declined}/decline`, undefined, host.token);
    await send('POST', `/bookings/${cancelled}/cancel`, undefined, host.token);
    await first.stop();

    forgetHistory();

    const again = await start({ databasePath });
    try {
      const read = (id: string) => call(again, 'GET', `/bookings/${id}/history`, undefined, traveller.token);
      expect((await read(instant)).body).toEqual([{ status: 'confirmed', by: null, at: expect.any(String) }]);
      expect((await read(requested)).body).toEqual([{ status: 'requested', by: traveller.id, at: expect.any(String) }]);
      expect((await read(accepted)).body).toEqual([{ status: 'confirmed', by: host.id, at: expect.any(String) }]);
      expect((await read(declined)).body).toEqual([{ status: 'declined', by: host.id, at: expect.any(String) }]);
      expect((await read(cancelled)).body).toEqual([{ status: 'cancelled', by: host.id, at: expect.any(String) }]);
    } finally {
      await again.stop();
    }
  });

  it('gives a request that expired while there was no history its request, then its expiry', async () => {
    const first = await start({ databasePath, bookingRequestTtlSeconds: 1 });
    const host = await signInAt(first, 'host@example.com', ['host']);
    const traveller = await signInAt(first, 'traveller@example.com', ['traveller']);
    const send = (method: string, path: string, body?: unknown, token?: string) =>
      call(first, method, path, body, token);

    const listingId = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${listingId}/tourist-tax`, { perGuestPerNight: 300 }, host.token);
    await send('PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, host.token);
    await send('POST', `/listings/${listingId}/publish`, undefined, host.token);
    const quote = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(10), checkOut: dayFromToday(12), guests: 1 },
      traveller.token,
    );
    const id = (await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token)).body.id as string;
    const { expiresAt } = (await send('GET', `/bookings/${id}`, undefined, traveller.token)).body;
    await first.stop();
    forgetHistory();

    await pastOneSecond();
    const again = await start({ databasePath });
    try {
      // The request is still stored as waiting, so it has its entry for that; reading it expires it.
      const read = await call(again, 'GET', `/bookings/${id}/history`, undefined, traveller.token);
      expect(read.body).toEqual([
        { status: 'requested', by: traveller.id, at: expect.any(String) },
        { status: 'expired', by: null, at: expiresAt },
      ]);
    } finally {
      await again.stop();
    }
  });
});
