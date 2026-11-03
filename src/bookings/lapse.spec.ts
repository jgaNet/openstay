import { testDatabaseUrl } from '../testing/test-database';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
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
const SECRET = 'whsec_test';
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

/** The payment deadline is a second away in these tests: waits past it. */
const TTL_SECONDS = 1;
const pastTheDeadline = () => new Promise(resolve => setTimeout(resolve, 1100));

/** The provider as a test double: it opens a payment for each idempotency key, as the provider does. */
async function startProvider(): Promise<{ url: string; close(): Promise<void> }> {
  const made = new Map<string, unknown>();
  let next = 1;
  const server: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const body = JSON.parse(raw);
      const key = String(request.headers['idempotency-key']);
      if (!made.has(key)) {
        const id = `pay_${next++}`;
        made.set(key, {
          id,
          amount: body.amount,
          reference: body.reference,
          status: 'requires_payment',
          payUrl: `https://pay.provider.example/${id}`,
        });
      }
      response.writeHead(201, { 'content-type': 'application/json' });
      response.end(JSON.stringify(made.get(key)));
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
  JSON.stringify({ id: `evt_lapse_${++eventCount}`, type, created: Math.floor(Date.now() / 1000), data });

describe('an unpaid booking lapses', () => {
  let app: Application;
  let provider: { url: string; close(): Promise<void> } | undefined;
  let host: Signed;
  let traveller: Signed;
  let otherTraveller: Signed;

  async function start(options: Record<string, unknown> = {}): Promise<void> {
    provider = await startProvider();
    app = await createApplication({
      databaseUrl: await testDatabaseUrl(),
      paymentTtlSeconds: TTL_SECONDS,
      // The jobs run only when a test asks: the reads settle the bookings with the time on their own.
      jobsIntervalSeconds: 3600,
      paymentProviderUrl: provider.url,
      paymentProviderKey: 'sk_test_provider',
      paymentWebhookSecret: SECRET,
      ...options,
    });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    otherTraveller = await signIn('someone@example.com', ['traveller']);
  }

  afterEach(async () => {
    await app?.stop();
    await provider?.close();
    provider = undefined;
  });

  async function send(method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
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
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  /** A published listing of the host's, in `mode`. */
  async function listing(mode: 'instant' | 'request' = 'instant'): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  /** A booking of the nights from `fromDays` to `toDays` after today, by `token`: confirmed at once, or a request. */
  async function bookingFor(listingId: string, fromDays = 10, toDays = 13, token = traveller.token): Promise<string> {
    const quote = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(fromDays), checkOut: dayFromToday(toDays), guests: 1 },
      token,
    );
    expect(quote.status).toBe(201);
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, token);
    expect(booked.status).toBe(201);
    return booked.body.id;
  }

  const read = (id: string, token = traveller.token) => send('GET', `/bookings/${id}`, undefined, token);
  const historyOf = async (id: string) => (await send('GET', `/bookings/${id}/history`, undefined, host.token)).body;

  it('shows a booking confirmed at once as due an hour after it was made, when no deadline is set', async () => {
    await start({ paymentTtlSeconds: undefined });
    const id = await bookingFor(await listing('instant'));
    const booking = (await read(id)).body;
    const [confirmed] = (await historyOf(id)).filter((entry: Body) => entry.status === 'confirmed');

    expect(booking.payment.dueBy).toBe(new Date(Date.parse(confirmed.at) + 3600 * 1000).toISOString());
  });

  it('counts the deadline of a request from the moment its host accepts it', async () => {
    await start({ paymentTtlSeconds: 90 });
    const id = await bookingFor(await listing('request'));
    expect((await read(id)).body.payment).toBeNull();

    await send('POST', `/bookings/${id}/accept`, undefined, host.token);
    const booking = (await read(id)).body;
    const accepted = (await historyOf(id)).find((entry: Body) => entry.status === 'confirmed');

    expect(booking.payment).toEqual({
      status: 'due',
      amount: booking.total,
      fee: 0,
      verified: false,
      disputed: false,
      refunded: 0,
      dueBy: new Date(Date.parse(accepted.at) + 90 * 1000).toISOString(),
    });
  });

  it('lapses a booking not paid past its deadline, with nobody acting, and records the lapse by nobody at the deadline', async () => {
    await start();
    const id = await bookingFor(await listing('instant'));
    const dueBy = (await read(id)).body.payment.dueBy;

    await pastTheDeadline();
    const booking = (await read(id)).body;
    const history = await historyOf(id);

    expect(booking.status).toBe('lapsed');
    expect(history.at(-1)).toEqual({ status: 'lapsed', by: null, at: dueBy });
  });

  it('lapses it on the jobs too, not only when it is read', async () => {
    await start();
    const id = await bookingFor(await listing('instant'));
    await pastTheDeadline();
    await app.runJobs();

    expect((await historyOf(id)).at(-1)).toMatchObject({ status: 'lapsed', by: null });
  });

  it('frees the nights of a lapsed booking, so that another traveller may book them', async () => {
    await start();
    const listingId = await listing('instant');
    const id = await bookingFor(listingId, 10, 13);
    await pastTheDeadline();

    const quote = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(10), checkOut: dayFromToday(13), guests: 1 },
      otherTraveller.token,
    );
    expect(quote.status).toBe(201);
    expect((await send('POST', '/bookings', { quoteId: quote.body.id }, otherTraveller.token)).status).toBe(201);
    expect((await read(id)).body.status).toBe('lapsed');
  });

  it('is no longer cancelled, changed or paid once lapsed', async () => {
    await start();
    const id = await bookingFor(await listing('instant'));
    await pastTheDeadline();

    expect((await send('POST', `/bookings/${id}/cancel`, undefined, traveller.token)).status).toBe(409);
    expect(
      (
        await send(
          'POST',
          `/bookings/${id}/change-dates`,
          { checkIn: dayFromToday(20), checkOut: dayFromToday(22) },
          traveller.token,
        )
      ).status,
    ).toBe(409);
    const paid = await send('POST', `/bookings/${id}/pay`, undefined, traveller.token);
    expect(paid.status).toBe(409);
    expect(paid.body).toEqual({ error: 'only a confirmed booking can be paid' });
    expect((await historyOf(id)).at(-1).status).toBe('lapsed');
  });

  it('does not lapse a booking paid before its deadline, and it stays confirmed', async () => {
    await start();
    const id = await bookingFor(await listing('instant'));
    const paid = await send('POST', `/bookings/${id}/pay`, undefined, traveller.token);
    expect(paid.status).toBe(201);
    const succeeded = event('payment.succeeded', { id: paid.body.paymentId, fee: 300 });
    const delivered = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: signed(succeeded),
      body: succeeded,
    });
    expect(delivered.status).toBe(204);

    await pastTheDeadline();
    const booking = (await read(id)).body;

    expect(booking.status).toBe('confirmed');
    expect(booking.payment).toMatchObject({ status: 'paid', fee: 300 });
  });

  it('refuses a deadline that is not a whole number of seconds, at least 1', async () => {
    await expect(createApplication({ databaseUrl: await testDatabaseUrl(), paymentTtlSeconds: 0 })).rejects.toThrow(
      'PAYMENT_TTL_SECONDS must be a whole number of seconds, at least 1 (got 0)',
    );
  });

  it('refuses a jobs interval that is not a whole number of seconds, at least 1', async () => {
    await expect(createApplication({ databaseUrl: await testDatabaseUrl(), jobsIntervalSeconds: 1.5 })).rejects.toThrow(
      'JOBS_INTERVAL_SECONDS must be a whole number of seconds, at least 1 (got 1.5)',
    );
  });
});
