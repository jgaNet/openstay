import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { testDatabaseUrl } from '../testing/test-database';
import { Application, createApplication } from '../app';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
type Body = any;

const PASSWORD = 'correct horse';
const SECRET = 'whsec_test';
const FEE = 300;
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
const dayFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

/** The payment provider as a test double: it opens a payment for each request, under a new id. */
async function startProvider(): Promise<{ url: string; close(): Promise<void> }> {
  let nextPayment = 1;
  const server: Server = createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      if (request.url !== '/payments') {
        response.writeHead(404).end();
        return;
      }
      const id = `pay_${nextPayment++}`;
      response.writeHead(201, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ id, status: 'requires_payment', payUrl: `https://pay.provider.example/${id}` }));
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the provider double has no port');
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
}

/** The headers that sign `body` as the provider does. */
function signed(body: string): Record<string, string> {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', SECRET).update(`${timestamp}.${body}`).digest('hex');
  return { 'content-type': 'application/json', 'provider-signature': `t=${timestamp},v1=${signature}` };
}

let eventCount = 0;

describe('the traveller export', () => {
  let app: Application;
  let provider: { url: string; close(): Promise<void> };
  let host: { id: string; token: string };
  let traveller: { id: string; token: string };
  let other: { id: string; token: string };

  beforeEach(async () => {
    provider = await startProvider();
    app = await createApplication({
      databaseUrl: await testDatabaseUrl(),
      jobsIntervalSeconds: 3600,
      paymentProviderUrl: provider.url,
      paymentProviderKey: 'sk_test_provider',
      paymentWebhookSecret: SECRET,
    });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    other = await signIn('other@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
    await provider.close();
  });

  async function send(method: string, path: string, body?: unknown, token?: string) {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app.address}/${app.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? (JSON.parse(text) as Body) : undefined };
  }

  async function signIn(email: string, roles: string[]): Promise<{ id: string; token: string }> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  /** A signed webhook with `type` and `data`: answers its status. */
  async function deliver(type: string, data: unknown): Promise<number> {
    const body = JSON.stringify({
      id: `evt_export_${++eventCount}`,
      type,
      created: Math.floor(Date.now() / 1000),
      data,
    });
    const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: signed(body),
      body,
    });
    return response.status;
  }

  async function publishedListing(mode: 'instant' | 'request'): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  async function quoteOf(token: string, listingId: string, from: number, to: number): Promise<Body> {
    const quote = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(from), checkOut: dayFromToday(to), guests: 1 },
      token,
    );
    expect(quote.status).toBe(201);
    return quote.body;
  }

  async function bookingOf(token: string, listingId: string, from: number, to: number): Promise<Body> {
    const quote = await quoteOf(token, listingId, from, to);
    const booked = await send('POST', '/bookings', { quoteId: quote.id }, token);
    expect(booked.status).toBe(201);
    return booked.body;
  }

  const exportOf = (token: string = traveller.token) => send('GET', '/accounts/me/export', undefined, token);

  it('refuses an export without a valid bearer token', async () => {
    expect((await send('GET', '/accounts/me/export')).status).toBe(401);
    expect((await send('GET', '/accounts/me/export', undefined, 'not-a-token')).status).toBe(401);
  });

  it('gives the account without its password', async () => {
    const { status, body } = await exportOf();

    expect(status).toBe(200);
    expect(body.account).toEqual({ id: traveller.id, email: 'traveller@example.com', roles: ['traveller'] });
    expect(JSON.stringify(body)).not.toContain('password');
  });

  it('gives each booking with its history and its conditions, and the host contact only once the stay is agreed', async () => {
    const listingId = await publishedListing('request');
    const booking = await bookingOf(traveller.token, listingId, 10, 13);

    let [mine] = (await exportOf()).body.bookings;
    expect(mine).toMatchObject({ id: booking.id, status: 'requested' });
    expect(mine).not.toHaveProperty('contact');
    expect(mine.history).toEqual([{ status: 'requested', by: traveller.id, at: expect.any(String) }]);
    expect(mine.conditions).toEqual([
      expect.objectContaining({
        version: 1,
        by: traveller.id,
        checkIn: dayFromToday(10),
        checkOut: dayFromToday(13),
        guests: 1,
      }),
    ]);

    expect((await send('POST', `/bookings/${booking.id}/accept`, undefined, host.token)).status).toBe(200);

    [mine] = (await exportOf()).body.bookings;
    expect(mine).toMatchObject({ status: 'confirmed', contact: { email: 'host@example.com' } });
    // The host's id is not given: only the traveller's own account is named in the history.
    expect(mine.history.map((entry: Body) => [entry.status, entry.by])).toEqual([
      ['requested', traveller.id],
      ['confirmed', null],
    ]);
  });

  it("gives none of another traveller's bookings, nor the host of a stay not theirs", async () => {
    const listingId = await publishedListing('request');
    const mine = await bookingOf(traveller.token, listingId, 10, 13);
    await bookingOf(other.token, listingId, 20, 23);

    const { body } = await exportOf();

    expect(body.bookings.map((booking: Body) => booking.id)).toEqual([mine.id]);
    expect(JSON.stringify(body)).not.toContain(other.id);
    expect(JSON.stringify(body)).not.toContain('other@example.com');
    // The host's id is named once, as the host of the traveller's own booking, which the booking itself shows.
    expect(JSON.stringify(body).split(host.id)).toHaveLength(2);
    expect(body.bookings[0].hostId).toBe(host.id);
  });

  it('gives a host who has no stays of their own no bookings, though their listing has some', async () => {
    const listingId = await publishedListing('request');
    await bookingOf(traveller.token, listingId, 10, 13);

    const { status, body } = await exportOf(host.token);

    expect(status).toBe(200);
    expect(body.bookings).toEqual([]);
    expect(body.quotes).toEqual([]);
  });

  it("gives its own quotes, running holds and favourites, and none of another traveller's", async () => {
    const listingId = await publishedListing('request');
    const otherListingId = await publishedListing('request');
    const quote = await quoteOf(traveller.token, listingId, 10, 13);
    await quoteOf(other.token, listingId, 20, 23);
    const hold = await send(
      'POST',
      '/holds',
      { listingId, checkIn: dayFromToday(50), checkOut: dayFromToday(52), guests: 1 },
      traveller.token,
    );
    expect(hold.status).toBe(201);
    await send(
      'POST',
      '/holds',
      { listingId, checkIn: dayFromToday(60), checkOut: dayFromToday(62), guests: 1 },
      other.token,
    );
    expect((await send('POST', `/listings/${listingId}/favourite`, undefined, traveller.token)).status).toBe(204);
    expect((await send('POST', `/listings/${otherListingId}/favourite`, undefined, other.token)).status).toBe(204);

    const { body } = await exportOf();

    expect(body.quotes.map((found: Body) => found.id)).toEqual([quote.id]);
    expect(body.holds.map((found: Body) => found.id)).toEqual([hold.body.id]);
    expect(body.favourites.map((found: Body) => found.id)).toEqual([listingId]);
  });

  it("gives its own receipts, and none of another traveller's payments", async () => {
    const listingId = await publishedListing('instant');
    const mine = await bookingOf(traveller.token, listingId, 10, 13);
    const theirs = await bookingOf(other.token, listingId, 20, 23);
    const paidMine = await send('POST', `/bookings/${mine.id}/pay`, undefined, traveller.token);
    const paidTheirs = await send('POST', `/bookings/${theirs.id}/pay`, undefined, other.token);
    expect(paidMine.status).toBe(201);
    expect(paidTheirs.status).toBe(201);
    expect(await deliver('payment.succeeded', { id: paidTheirs.body.paymentId, fee: FEE })).toBe(204);
    expect(await deliver('payment.succeeded', { id: paidMine.body.paymentId, fee: FEE })).toBe(204);

    const total = (await send('GET', `/bookings/${mine.id}`, undefined, traveller.token)).body.total;
    const { body } = await exportOf();

    expect(body.receipts).toEqual([
      { number: 2, kind: 'payment', bookingId: mine.id, amount: total, at: expect.any(String) },
    ]);
  });
});
