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

describe('the contact of a booking', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;
  let otherTraveller: Signed;

  async function start(options: { bookingRequestTtlSeconds?: number } = {}): Promise<Application> {
    const started = await createApplication({ databaseUrl: await testDatabaseUrl(), ...options });
    await started.start(0);
    return started;
  }

  const send = (method: string, path: string, body?: unknown, token?: string) => call(app, method, path, body, token);

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  /** A published listing of the host's, in `mode`. */
  async function listing(mode: 'instant' | 'request'): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 300 }, host.token);
    await send('PUT', `/listings/${id}/booking-mode`, { mode }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  /** A booking of the traveller's for three nights, `daysAhead` days from today. */
  async function bookingOn(listingId: string, daysAhead = 10): Promise<string> {
    const quote = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(daysAhead), checkOut: dayFromToday(daysAhead + 3), guests: 1 },
      traveller.token,
    );
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
    expect(booked.status).toBe(201);
    return booked.body.id;
  }

  const readAs = (id: string, signed: Signed) => call(app, 'GET', `/bookings/${id}`, undefined, signed.token);

  beforeEach(async () => {
    app = await start();
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    otherTraveller = await signIn('someone@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  it('is shown to neither party while the request waits for its host', async () => {
    const id = await bookingOn(await listing('request'));
    for (const signed of [traveller, host]) {
      const read = await readAs(id, signed);
      expect(read.status).toBe(200);
      expect(read.body).not.toHaveProperty('contact');
    }
  });

  it('is never shown for a request that was declined', async () => {
    const id = await bookingOn(await listing('request'));
    expect((await send('POST', `/bookings/${id}/decline`, undefined, host.token)).status).toBe(200);
    for (const signed of [traveller, host]) {
      expect((await readAs(id, signed)).body).not.toHaveProperty('contact');
    }
  });

  it('shows the traveller the host’s email, and the host the traveller’s, once the request is accepted', async () => {
    const id = await bookingOn(await listing('request'));
    expect((await send('POST', `/bookings/${id}/accept`, undefined, host.token)).status).toBe(200);
    expect((await readAs(id, traveller)).body.contact).toEqual({ email: 'host@example.com' });
    expect((await readAs(id, host)).body.contact).toEqual({ email: 'traveller@example.com' });
  });

  it('shows both parties each other’s email for a stay confirmed at once', async () => {
    const id = await bookingOn(await listing('instant'));
    expect((await readAs(id, traveller)).body.contact).toEqual({ email: 'host@example.com' });
    expect((await readAs(id, host)).body.contact).toEqual({ email: 'traveller@example.com' });
  });

  it('keeps showing both parties each other’s email after a confirmed booking is cancelled', async () => {
    const id = await bookingOn(await listing('instant'));
    expect((await send('POST', `/bookings/${id}/cancel`, undefined, traveller.token)).status).toBe(200);
    expect((await readAs(id, traveller)).body).toMatchObject({
      status: 'cancelled',
      contact: { email: 'host@example.com' },
    });
    expect((await readAs(id, host)).body).toMatchObject({
      status: 'cancelled',
      contact: { email: 'traveller@example.com' },
    });
  });

  it('is shown in the answer to the host’s decision and to a cancellation, as it is in a read', async () => {
    const id = await bookingOn(await listing('request'));
    const accepted = await send('POST', `/bookings/${id}/accept`, undefined, host.token);
    expect(accepted.body.contact).toEqual({ email: 'traveller@example.com' });
    const cancelled = await send('POST', `/bookings/${id}/cancel`, undefined, traveller.token);
    expect(cancelled.body).toEqual((await readAs(id, traveller)).body);
  });

  it('is shown to no one but the two parties', async () => {
    const id = await bookingOn(await listing('instant'));
    expect((await readAs(id, otherTraveller)).status).toBe(404);
    expect((await readAs(id, otherHost)).status).toBe(404);
  });

  it('is the other party’s email, never the reader’s own', async () => {
    const id = await bookingOn(await listing('instant'));
    expect((await readAs(id, traveller)).body.contact.email).not.toBe('traveller@example.com');
    expect((await readAs(id, host)).body.contact.email).not.toBe('host@example.com');
  });
});

describe('the contact of a request that expires', () => {
  let app: Application;

  afterEach(async () => {
    await app.stop();
  });

  it('is never shown: neither party sees the other once the request has expired', async () => {
    app = await createApplication({ databaseUrl: await testDatabaseUrl(), bookingRequestTtlSeconds: 1 });
    await app.start(0);
    const send = (method: string, path: string, body?: unknown, token?: string) => call(app, method, path, body, token);

    await send('POST', '/accounts', { email: 'host@example.com', password: PASSWORD, roles: ['host'] });
    await send('POST', '/accounts', { email: 'traveller@example.com', password: PASSWORD, roles: ['traveller'] });
    const hostToken = (await send('POST', '/accounts/login', { email: 'host@example.com', password: PASSWORD })).body
      .token as string;
    const travellerToken = (
      await send('POST', '/accounts/login', { email: 'traveller@example.com', password: PASSWORD })
    ).body.token as string;

    const listingId = (await send('POST', '/listings', description, hostToken)).body.id;
    await send('PUT', `/listings/${listingId}/tourist-tax`, { perGuestPerNight: 300 }, hostToken);
    await send('PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, hostToken);
    await send('POST', `/listings/${listingId}/publish`, undefined, hostToken);
    const quote = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(10), checkOut: dayFromToday(13), guests: 1 },
      travellerToken,
    );
    const id = (await send('POST', '/bookings', { quoteId: quote.body.id }, travellerToken)).body.id;

    await pastOneSecond();
    for (const token of [travellerToken, hostToken]) {
      const read = await send('GET', `/bookings/${id}`, undefined, token);
      expect(read.body.status).toBe('expired');
      expect(read.body).not.toHaveProperty('contact');
    }
  });
});
