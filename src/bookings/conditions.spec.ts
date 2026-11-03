import { testDatabaseUrl } from '../testing/test-database';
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

async function start(options: { bookingRequestTtlSeconds?: number } = {}): Promise<Application> {
  const started = await createApplication({ databaseUrl: await testDatabaseUrl(), ...options });
  await started.start(0);
  return started;
}

describe('the conditions a booking was under, and the traveller quotes', () => {
  let app: Application;
  let host: Signed;
  let traveller: Signed;
  let stranger: Signed;

  const send = (method: string, path: string, body?: unknown, token?: string) => call(app, method, path, body, token);

  async function listing(mode: 'instant' | 'request' = 'instant'): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  async function quoteOn(listingId: string, daysAhead = 10, nights = 3): Promise<string> {
    const quote = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(daysAhead), checkOut: dayFromToday(daysAhead + nights), guests: 1 },
      traveller.token,
    );
    expect(quote.status).toBe(201);
    return quote.body.id;
  }

  async function bookingOn(listingId: string): Promise<string> {
    const booked = await send('POST', '/bookings', { quoteId: await quoteOn(listingId) }, traveller.token);
    expect(booked.status).toBe(201);
    return booked.body.id;
  }

  const conditions = (id: string, token = traveller.token) =>
    send('GET', `/bookings/${id}/conditions`, undefined, token);

  beforeEach(async () => {
    app = await start();
    host = await signInAt(app, 'host@example.com', ['host']);
    traveller = await signInAt(app, 'traveller@example.com', ['traveller']);
    stranger = await signInAt(app, 'stranger@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  it('has one version for a new booking, brought by its traveller, even when confirmed at once', async () => {
    const id = await bookingOn(await listing('instant'));
    const booking = (await send('GET', `/bookings/${id}`, undefined, traveller.token)).body;
    const read = await conditions(id);
    expect(read.status).toBe(200);
    expect(read.body).toEqual([
      {
        version: 1,
        since: expect.any(String),
        by: traveller.id,
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        guests: booking.guests,
        lines: booking.lines,
        total: booking.total,
        cancellationPolicy: booking.cancellationPolicy,
        houseRules: booking.houseRules,
      },
    ]);
    expect(Number.isNaN(Date.parse(read.body[0].since))).toBe(false);
  });

  it('is read by the host, and not by anyone else', async () => {
    const id = await bookingOn(await listing());
    expect((await conditions(id, host.token)).status).toBe(200);
    expect((await conditions(id, stranger.token)).status).toBe(404);
    expect((await conditions('nope')).status).toBe(404);
    expect((await send('GET', `/bookings/${id}/conditions`)).status).toBe(401);
  });

  it('adds a version for a change of dates, and leaves the first as it was whatever the listing does', async () => {
    const listingId = await listing();
    const id = await bookingOn(listingId);
    const first = (await conditions(id)).body[0];
    await send(
      'PUT',
      `/listings/${listingId}`,
      { ...description, nightlyPrice: 20000, cancellationPolicy: 'strict' },
      host.token,
    );
    const changed = await send(
      'POST',
      `/bookings/${id}/change-dates`,
      { checkIn: dayFromToday(30), checkOut: dayFromToday(32) },
      traveller.token,
    );
    expect(changed.status).toBe(200);
    const read = (await conditions(id)).body;
    expect(read).toHaveLength(2);
    expect(read[0]).toEqual(first);
    expect(read[1]).toMatchObject({
      version: 2,
      by: traveller.id,
      checkIn: dayFromToday(30),
      checkOut: dayFromToday(32),
      total: changed.body.total,
      lines: changed.body.lines,
      cancellationPolicy: first.cancellationPolicy,
      houseRules: first.houseRules,
    });
    expect(Date.parse(read[1].since)).toBeGreaterThanOrEqual(Date.parse(read[0].since));
  });

  it('does not add a version for an accept or a cancellation', async () => {
    const id = await bookingOn(await listing('request'));
    await send('POST', `/bookings/${id}/accept`, undefined, host.token);
    await send('POST', `/bookings/${id}/cancel`, undefined, traveller.token);
    expect((await conditions(id)).body).toHaveLength(1);
  });

  it('lists a traveller’s quotes, the most recent first, with whether each is valid', async () => {
    const listingId = await listing();
    const first = await quoteOn(listingId, 10);
    const second = await quoteOn(listingId, 20);
    const read = await send('GET', '/quotes/mine', undefined, traveller.token);
    expect(read.status).toBe(200);
    expect(read.body.map((q: Body) => q.id)).toEqual([second, first]);
    expect(read.body[0]).toEqual({
      id: second,
      listingId,
      checkIn: dayFromToday(20),
      checkOut: dayFromToday(23),
      guests: 1,
      total: expect.any(Number),
      validUntil: expect.any(String),
      valid: true,
    });
    expect((await send('GET', '/quotes/mine', undefined, stranger.token)).body).toEqual([]);
    expect((await send('GET', '/quotes/mine')).status).toBe(401);
  });

  it('keeps a booked quote valid until its time, and calls a past one not valid', async () => {
    const short = await createApplication({ databaseUrl: await testDatabaseUrl(), quoteTtlSeconds: 1 });
    await short.start(0);
    try {
      const h = await signInAt(short, 'h@example.com', ['host']);
      const t = await signInAt(short, 't@example.com', ['traveller']);
      const l = (await call(short, 'POST', '/listings', description, h.token)).body.id;
      await call(short, 'POST', `/listings/${l}/publish`, undefined, h.token);
      const q = await call(
        short,
        'POST',
        '/quotes',
        { listingId: l, checkIn: dayFromToday(10), checkOut: dayFromToday(12), guests: 1 },
        t.token,
      );
      await call(short, 'POST', '/bookings', { quoteId: q.body.id }, t.token);
      expect((await call(short, 'GET', '/quotes/mine', undefined, t.token)).body[0].valid).toBe(true);
      await pastOneSecond();
      expect((await call(short, 'GET', '/quotes/mine', undefined, t.token)).body[0].valid).toBe(false);
    } finally {
      await short.stop();
    }
  });
});
