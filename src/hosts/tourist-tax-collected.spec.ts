import { testDatabaseUrl } from '../testing/test-database';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { Application, createApplication } from '../app';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
type Body = any;

interface Signed {
  id: string;
  token: string;
}

const PASSWORD = 'correct horse';
const SECRET = 'whsec_test';
const FEE = 300;
const TAX = 350;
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
/** `YYYY-MM-DD` for the day `days` after `day`. */
const addDays = (day: string, days: number): string =>
  new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * The month 60 days from today, as `YYYY-MM`. Its fifteenth is well ahead of today, so a stay checking in on it can be
 * quoted, and the month after it, `NEXT_MONTH`, is a month of its own.
 */
const MONTH = dayFromToday(60).slice(0, 7);
const NEXT_MONTH = addDays(`${MONTH}-15`, 31).slice(0, 7);
/** A check-in on the fifteenth of `month`: a stay of a few nights stays in that month. */
const on = (month: string): string => `${month}-15`;

/**
 * The payment provider as a test double: it opens a payment or a refund for each idempotency key, and gives the same one
 * back for a key it has answered. Its refunds are `re_1`, `re_2`, ... in the order it was asked for them.
 */
async function startProvider(): Promise<{ url: string; close(): Promise<void> }> {
  const byKey = new Map<string, Body>();
  let payments = 0;
  let refunds = 0;
  const server: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const key = `${request.url}:${String(request.headers['idempotency-key'])}`;
      const answer = (status: number, json: unknown) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(json));
      };
      const opening = (make: () => Body): Body => {
        if (!byKey.has(key)) {
          byKey.set(key, make());
        }
        return byKey.get(key);
      };
      if (request.url === '/payments') {
        return answer(
          201,
          opening(() => {
            const id = `pay_${++payments}`;
            return { id, status: 'requires_payment', payUrl: `https://pay.provider.example/${id}` };
          }),
        );
      }
      if (request.url === '/refunds') {
        return answer(
          201,
          opening(() => ({ id: `re_${++refunds}`, status: 'pending' })),
        );
      }
      answer(404, { error: 'no such route' });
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
const event = (type: string, data: unknown): string =>
  JSON.stringify({ id: `evt_collected_${++eventCount}`, type, created: Math.floor(Date.now() / 1000), data });

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('the tourist tax a host collected, per city and month', () => {
  let app: Application;
  let provider: { url: string; close(): Promise<void> };
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;

  beforeEach(async () => {
    provider = await startProvider();
    app = await createApplication({
      databaseUrl: await testDatabaseUrl(),
      jobsIntervalSeconds: 3600,
      paymentTtlSeconds: 1,
      paymentProviderUrl: provider.url,
      paymentProviderKey: 'sk_test_provider',
      paymentWebhookSecret: SECRET,
    });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other-host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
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

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  /** A webhook, signed, with `type` and `data`: answers its status. */
  async function deliver(type: string, data: unknown): Promise<number> {
    const body = event(type, data);
    const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: signed(body),
      body,
    });
    return response.status;
  }

  const collected = (month: string, token = host.token) =>
    send('GET', `/hosts/me/tourist-tax?month=${month}`, undefined, token);

  /**
   * A booking of one listing in `city` taxed at `tax` a guest a night, owned by `owner`, checking in on `checkIn` for
   * `nights` nights, for `guests` guests. Instant unless `mode` says a request. `paid` has the traveller pay it, and the
   * provider say the payment succeeded, with `FEE`. Each call makes a listing of its own.
   */
  async function booking(
    options: {
      owner?: Signed;
      city?: string;
      tax?: number;
      checkIn: string;
      nights?: number;
      guests?: number;
      mode?: 'instant' | 'request';
      paid?: boolean;
    } = { checkIn: on(MONTH) },
  ): Promise<{ id: string; listing: string; paymentId: string; total: number }> {
    const owner = options.owner ?? host;
    const listing: string = (
      await send('POST', '/listings', { ...description, city: options.city ?? 'Lisbon' }, owner.token)
    ).body.id;
    await send('PUT', `/listings/${listing}/booking-mode`, { mode: options.mode ?? 'instant' }, owner.token);
    await send('PUT', `/listings/${listing}/tourist-tax`, { perGuestPerNight: options.tax ?? TAX }, owner.token);
    await send('POST', `/listings/${listing}/publish`, undefined, owner.token);
    const quote = await send(
      'POST',
      '/quotes',
      {
        listingId: listing,
        checkIn: options.checkIn,
        checkOut: addDays(options.checkIn, options.nights ?? 3),
        guests: options.guests ?? 2,
      },
      traveller.token,
    );
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
    expect(booked.status).toBe(201);
    const id: string = booked.body.id;
    let paymentId = '';
    if (options.paid) {
      const paid = await send('POST', `/bookings/${id}/pay`, undefined, traveller.token);
      expect(paid.status).toBe(201);
      paymentId = paid.body.paymentId;
      expect(await deliver('payment.succeeded', { id: paymentId, fee: FEE })).toBe(204);
    }
    const total = (await send('GET', `/bookings/${id}`, undefined, traveller.token)).body.total;
    return { id, listing, paymentId, total };
  }

  it('is for hosts only, and only signed in', async () => {
    expect((await send('GET', `/hosts/me/tourist-tax?month=${MONTH}`)).status).toBe(401);
    expect((await collected(MONTH, traveller.token)).status).toBe(403);
  });

  it('asks for a month written YYYY-MM: 400 when none is given, 422 when it is not a real month', async () => {
    expect((await send('GET', '/hosts/me/tourist-tax', undefined, host.token)).status).toBe(400);
    expect((await collected('2026-13')).status).toBe(422);
    expect((await collected('2026-7')).status).toBe(422);
    expect((await collected('2026-00')).status).toBe(422);
  });

  it('is empty while nothing was paid through the provider: unpaid, declared by its host, or still requested', async () => {
    await booking({ checkIn: on(MONTH) });
    const declared = await booking({ checkIn: on(MONTH) });
    expect((await send('POST', `/bookings/${declared.id}/declare-paid`, undefined, host.token)).status).toBe(200);
    await booking({ checkIn: on(MONTH), mode: 'request' });

    expect((await collected(MONTH)).body).toEqual([]);
  });

  it('is the tax of each paid stay checking in that month, per city, cities in alphabetical order', async () => {
    await booking({ city: 'Porto', tax: 200, guests: 1, nights: 1, checkIn: on(MONTH), paid: true });
    await booking({ checkIn: on(MONTH), guests: 2, nights: 3, paid: true });
    await booking({ checkIn: on(MONTH), guests: 1, nights: 2, paid: true });
    await booking({ checkIn: on(NEXT_MONTH), guests: 2, nights: 3, paid: true });

    expect(await collected(MONTH)).toMatchObject({
      status: 200,
      body: [
        { city: 'Lisbon', collected: 2800 },
        { city: 'Porto', collected: 200 },
      ],
    });
    expect(await collected(NEXT_MONTH)).toMatchObject({ status: 200, body: [{ city: 'Lisbon', collected: 2100 }] });
  });

  it('is one city whatever the case of its spelling, named by the lowest spelling', async () => {
    await booking({ checkIn: on(MONTH), guests: 2, nights: 3, paid: true });
    await booking({ city: 'lisbon', guests: 1, nights: 1, paid: true, checkIn: on(MONTH) });

    expect(await collected(MONTH)).toMatchObject({ status: 200, body: [{ city: 'Lisbon', collected: 2450 }] });
  });

  it('counts nothing of another host', async () => {
    await booking({ owner: otherHost, checkIn: on(MONTH), paid: true });

    expect((await collected(MONTH)).body).toEqual([]);
    expect(await collected(MONTH, otherHost.token)).toMatchObject({
      status: 200,
      body: [{ city: 'Lisbon', collected: 2100 }],
    });
  });

  it('is kept as the quote said it was, when the host declares a new tax later', async () => {
    const stay = await booking({ checkIn: on(MONTH), guests: 2, nights: 3, paid: true });
    await send('PUT', `/listings/${stay.listing}/tourist-tax`, { perGuestPerNight: 900 }, host.token);

    expect(await collected(MONTH)).toMatchObject({ status: 200, body: [{ city: 'Lisbon', collected: 2100 }] });
  });

  it('counts a traveller cancellation only once its refund of the tax has succeeded', async () => {
    const today = dayFromToday(0).slice(0, 7);
    const stay = await booking({ checkIn: dayFromToday(0), guests: 2, nights: 3, paid: true });
    expect((await send('POST', `/bookings/${stay.id}/cancel`, undefined, traveller.token)).status).toBe(200);
    expect(await collected(today)).toMatchObject({ status: 200, body: [{ city: 'Lisbon', collected: 2100 }] });

    await app.runJobs();
    expect(await collected(today)).toMatchObject({ status: 200, body: [{ city: 'Lisbon', collected: 2100 }] });

    expect(await deliver('refund.succeeded', { id: 're_1', payment: stay.paymentId, amount: 2100 })).toBe(204);
    expect((await collected(today)).body).toEqual([]);
  });

  it('counts nothing of a paid stay the host cancelled, once it is refunded', async () => {
    const stay = await booking({ checkIn: on(MONTH), guests: 2, nights: 3, paid: true });
    expect((await send('POST', `/bookings/${stay.id}/cancel`, undefined, host.token)).status).toBe(200);
    await app.runJobs();
    expect(await deliver('refund.succeeded', { id: 're_1', payment: stay.paymentId, amount: stay.total })).toBe(204);

    expect((await collected(MONTH)).body).toEqual([]);
  });

  it("takes a host's partial refund off the tax first, and a refund past the tax leaves none of it", async () => {
    const stay = await booking({ checkIn: on(MONTH), guests: 2, nights: 3, paid: true });
    const refund = (amount: number) =>
      send('POST', `/bookings/${stay.id}/refunds`, { amount, reason: 'late check-in' }, host.token);

    expect((await refund(1000)).status).toBe(201);
    await app.runJobs();
    expect(await deliver('refund.succeeded', { id: 're_1', payment: stay.paymentId, amount: 1000 })).toBe(204);
    expect(await collected(MONTH)).toMatchObject({ status: 200, body: [{ city: 'Lisbon', collected: 1100 }] });

    expect((await refund(1500)).status).toBe(201);
    await app.runJobs();
    expect(await deliver('refund.succeeded', { id: 're_2', payment: stay.paymentId, amount: 1500 })).toBe(204);
    expect((await collected(MONTH)).body).toEqual([]);
  });

  it('counts nothing of a lapsed stay, even when its payment succeeded late and was refunded', async () => {
    const stay = await booking({ checkIn: on(MONTH), guests: 2, nights: 3 });
    const paid = await send('POST', `/bookings/${stay.id}/pay`, undefined, traveller.token);
    expect(paid.status).toBe(201);
    await sleep(1100);
    await app.runJobs();
    expect((await send('GET', `/bookings/${stay.id}`, undefined, traveller.token)).body.status).toBe('lapsed');

    expect(await deliver('payment.succeeded', { id: paid.body.paymentId, fee: FEE })).toBe(204);
    await app.runJobs();

    expect((await collected(MONTH)).body).toEqual([]);
  });
});
