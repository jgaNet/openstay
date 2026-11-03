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
interface RefundCall {
  readonly body: { payment: string; amount: number; reference: string };
  readonly key: string;
}
/**
 * The provider as a test double. It opens a payment for each idempotency key, as the provider does. It accepts a refund
 * while `refunds` is `ok`, and refuses it with a 400 while it is `refuse`; `calls` is every refund it was asked.
 */
interface ProviderDouble {
  url: string;
  refunds: 'ok' | 'refuse';
  readonly calls: RefundCall[];
  close(): Promise<void>;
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

async function startProvider(): Promise<ProviderDouble> {
  const payments = new Map<string, unknown>();
  const refunded = new Map<string, unknown>();
  let nextPayment = 1;
  let nextRefund = 1;
  const double: ProviderDouble = {
    url: '',
    refunds: 'ok',
    calls: [],
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
  const server: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const body = JSON.parse(raw);
      const key = String(request.headers['idempotency-key']);
      if (request.url === '/payments') {
        if (!payments.has(key)) {
          const id = `pay_${nextPayment++}`;
          payments.set(key, {
            id,
            amount: body.amount,
            reference: body.reference,
            status: 'requires_payment',
            payUrl: `https://pay.provider.example/${id}`,
          });
        }
        response.writeHead(201, { 'content-type': 'application/json' });
        response.end(JSON.stringify(payments.get(key)));
        return;
      }
      double.calls.push({ body, key });
      if (double.refunds === 'refuse') {
        response.writeHead(400, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'the amount is more than what is left to refund' }));
        return;
      }
      if (!refunded.has(key)) {
        refunded.set(key, {
          id: `re_${nextRefund++}`,
          payment: body.payment,
          amount: body.amount,
          reference: body.reference,
          status: 'pending',
        });
      }
      response.writeHead(201, { 'content-type': 'application/json' });
      response.end(JSON.stringify(refunded.get(key)));
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the provider double has no port');
  }
  double.url = `http://127.0.0.1:${address.port}`;
  return double;
}

/** The headers that sign `body` as the provider does. */
function signed(body: string): Record<string, string> {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', SECRET).update(`${timestamp}.${body}`).digest('hex');
  return { 'content-type': 'application/json', 'provider-signature': `t=${timestamp},v1=${signature}` };
}

let eventCount = 0;
const event = (type: string, data: unknown): string =>
  JSON.stringify({ id: `evt_late_${++eventCount}`, type, created: Math.floor(Date.now() / 1000), data });

describe('a payment that succeeds after its booking lapsed', () => {
  let app: Application;
  let provider: ProviderDouble;
  let host: Signed;
  let traveller: Signed;

  beforeEach(async () => {
    provider = await startProvider();
    app = await createApplication({
      databaseUrl: await testDatabaseUrl(),
      paymentTtlSeconds: TTL_SECONDS,
      jobsIntervalSeconds: 3600,
      paymentProviderUrl: provider.url,
      paymentProviderKey: 'sk_test_provider',
      paymentWebhookSecret: SECRET,
    });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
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

  /** An instant booking of the traveller's, and the payment the traveller makes for it, before its deadline. */
  async function bookingAndPayment(): Promise<{ id: string; paymentId: string; total: number }> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode: 'instant' }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    const quote = await send(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(13), guests: 1 },
      traveller.token,
    );
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
    expect(booked.status).toBe(201);
    const bookingId: string = booked.body.id;
    const total: number = (await send('GET', `/bookings/${bookingId}`, undefined, traveller.token)).body.total;
    const paid = await send('POST', `/bookings/${bookingId}/pay`, undefined, traveller.token);
    expect(paid.status).toBe(201);
    return { id: bookingId, paymentId: paid.body.paymentId, total };
  }

  /** The provider says the payment `paymentId` succeeded, with a fee of 300 cents, as a signed webhook. */
  async function paymentSucceeds(paymentId: string): Promise<void> {
    const body = event('payment.succeeded', { id: paymentId, fee: 300 });
    const delivered = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: signed(body),
      body,
    });
    expect(delivered.status).toBe(204);
  }

  it('asks the provider to refund the whole payment, with the booking as the reference, and the booking stays lapsed', async () => {
    const { id, paymentId, total } = await bookingAndPayment();
    await pastTheDeadline();
    await paymentSucceeds(paymentId);
    expect((await send('GET', `/bookings/${id}`, undefined, traveller.token)).body.status).toBe('lapsed');

    await app.runJobs();

    expect(provider.calls).toEqual([
      { body: { payment: paymentId, amount: total, reference: id }, key: `refund:${paymentId}` },
    ]);
    expect((await send('GET', `/bookings/${id}`, undefined, traveller.token)).body.status).toBe('lapsed');
  });

  it('lapses the booking when the payment arrives after its deadline, before anything else reads it', async () => {
    const { id, paymentId } = await bookingAndPayment();
    await pastTheDeadline();
    // Nothing reads the booking between the deadline and the provider's word that the payment succeeded.
    await paymentSucceeds(paymentId);

    expect((await send('GET', `/bookings/${id}`, undefined, traveller.token)).body.status).toBe('lapsed');
    await app.runJobs();
    expect(provider.calls.map(call => call.body.payment)).toEqual([paymentId]);
  });

  it('asks again on the next run while the provider refuses, and stops once it accepts', async () => {
    const { paymentId } = await bookingAndPayment();
    await pastTheDeadline();
    await paymentSucceeds(paymentId);

    provider.refunds = 'refuse';
    await app.runJobs();
    await app.runJobs();
    expect(provider.calls).toHaveLength(2);

    provider.refunds = 'ok';
    await app.runJobs();
    expect(provider.calls).toHaveLength(3);
    expect(provider.calls.map(call => call.key)).toEqual([
      `refund:${paymentId}`,
      `refund:${paymentId}`,
      `refund:${paymentId}`,
    ]);

    await app.runJobs();
    expect(provider.calls).toHaveLength(3);
  });

  it('does not refund a payment that succeeded before the deadline, and the booking is paid', async () => {
    const { id, paymentId } = await bookingAndPayment();
    await paymentSucceeds(paymentId);
    await pastTheDeadline();
    await app.runJobs();

    expect(provider.calls).toEqual([]);
    const booking = (await send('GET', `/bookings/${id}`, undefined, traveller.token)).body;
    expect(booking.status).toBe('confirmed');
    expect(booking.payment).toMatchObject({ status: 'paid', fee: 300 });
  });
});
