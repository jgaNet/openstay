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
 * The provider as a test double. It opens a payment for each idempotency key, and a refund for each key, as the provider
 * does. It accepts a refund while `refunds` is `ok`, and refuses it with a 400 while it is `refuse`; `calls` is every refund
 * it was asked.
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
  JSON.stringify({ id: `evt_refund_${++eventCount}`, type, created: Math.floor(Date.now() / 1000), data });

describe('refunds of a cancelled booking, through the provider', () => {
  let app: Application;
  let provider: ProviderDouble;
  let host: Signed;
  let traveller: Signed;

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

  const read = async (id: string): Promise<Body> =>
    (await send('GET', `/bookings/${id}`, undefined, traveller.token)).body;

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

  /**
   * An instant booking of the traveller's, with the given policy and check-in in `checkInDays` days. `paid` says how far its
   * payment got: `never` makes none, `pending` makes one the provider has not said anything about, `succeeded` has the
   * provider say it went through. The payment id is empty when none was made.
   */
  async function booking(
    options: { policy?: string; checkInDays?: number; paid?: 'never' | 'pending' | 'succeeded' } = {},
  ): Promise<{ id: string; paymentId: string; total: number }> {
    const id = (
      await send('POST', '/listings', { ...description, cancellationPolicy: options.policy ?? 'moderate' }, host.token)
    ).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode: 'instant' }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    const checkIn = options.checkInDays ?? 10;
    const quote = await send(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(checkIn), checkOut: dayFromToday(checkIn + 3), guests: 1 },
      traveller.token,
    );
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
    expect(booked.status).toBe(201);
    const bookingId: string = booked.body.id;
    const paidState = options.paid ?? 'succeeded';
    let paymentId = '';
    if (paidState !== 'never') {
      const paid = await send('POST', `/bookings/${bookingId}/pay`, undefined, traveller.token);
      expect(paid.status).toBe(201);
      paymentId = paid.body.paymentId;
      if (paidState === 'succeeded') {
        expect(await deliver('payment.succeeded', { id: paymentId, fee: 300 })).toBe(204);
      }
    }
    return { id: bookingId, paymentId, total: (await read(bookingId)).total };
  }

  const cancelAs = (id: string, token: string) => send('POST', `/bookings/${id}/cancel`, undefined, token);

  it('asks the provider to refund the whole payment when the host cancels, with the booking as the reference', async () => {
    const { id, paymentId, total } = await booking();
    expect((await cancelAs(id, host.token)).body.refund).toEqual({ amount: total, status: 'owed' });

    await app.runJobs();

    expect(provider.calls).toEqual([
      { body: { payment: paymentId, amount: total, reference: id }, key: `refund:${paymentId}` },
    ]);
    expect(await read(id)).toMatchObject({
      status: 'cancelled',
      refund: { amount: total, status: 'pending' },
      payment: { status: 'paid', refunded: 0 },
    });

    expect(await deliver('refund.succeeded', { id: 're_1', payment: paymentId, amount: total, reference: id })).toBe(
      204,
    );
    expect(await read(id)).toMatchObject({
      status: 'cancelled',
      refund: { amount: total, status: 'refunded' },
      payment: { status: 'paid', refunded: total },
    });

    // Refunded in full: nothing more is asked.
    await app.runJobs();
    expect(provider.calls).toHaveLength(1);
  });

  it('refunds a traveller who cancels what the policy gives back, and asks the provider for that', async () => {
    // Moderate, two days before check-in: half of the host’s lines (36000 + 2500), the tourist tax in full (none here).
    const { id, paymentId } = await booking({ policy: 'moderate', checkInDays: 2 });
    expect((await cancelAs(id, traveller.token)).body.refund).toEqual({ amount: 19250, status: 'owed' });

    await app.runJobs();

    expect(provider.calls.map(call => [call.body.payment, call.body.amount])).toEqual([[paymentId, 19250]]);
    expect((await read(id)).refund).toEqual({ amount: 19250, status: 'pending' });
  });

  it('sends nothing for a booking never paid: its refund stays owed, as the cancellation left it', async () => {
    const { id, total } = await booking({ paid: 'never' });
    await cancelAs(id, host.token);

    await app.runJobs();

    expect(provider.calls).toEqual([]);
    expect(await read(id)).toMatchObject({ status: 'cancelled', refund: { amount: total, status: 'owed' } });
  });

  it('sends nothing for a refundable amount of zero, and never reads it refunded', async () => {
    // Strict, three days before check-in, with no tourist tax: nothing of the host’s lines comes back.
    const { id } = await booking({ policy: 'strict', checkInDays: 3 });
    expect((await cancelAs(id, traveller.token)).body.refund).toEqual({ amount: 0, status: 'owed' });

    await app.runJobs();

    expect(provider.calls).toEqual([]);
    expect((await read(id)).refund).toEqual({ amount: 0, status: 'owed' });
  });

  it('asks again on each run while the provider refuses, and stops once it accepts', async () => {
    const { id, paymentId, total } = await booking();
    await cancelAs(id, host.token);

    provider.refunds = 'refuse';
    await app.runJobs();
    await app.runJobs();
    expect(provider.calls).toHaveLength(2);
    expect(await read(id)).toMatchObject({ refund: { amount: total, status: 'owed' } });

    provider.refunds = 'ok';
    await app.runJobs();
    expect(provider.calls.map(call => call.key)).toEqual([
      `refund:${paymentId}`,
      `refund:${paymentId}`,
      `refund:${paymentId}`,
    ]);
    expect(await read(id)).toMatchObject({ refund: { amount: total, status: 'pending' } });
  });

  it('owes a refund again when it fails, asks with a key of its own, and reads refunded only when the provider says so', async () => {
    const { id, paymentId, total } = await booking();
    await cancelAs(id, host.token);
    await app.runJobs();
    expect(await deliver('refund.failed', { id: 're_1', payment: paymentId, amount: total, reference: id })).toBe(204);
    expect(await read(id)).toMatchObject({ refund: { amount: total, status: 'owed' } });

    await app.runJobs();

    expect(provider.calls.map(call => call.key)).toEqual([`refund:${paymentId}`, `refund:${paymentId}:1`]);
    expect(await read(id)).toMatchObject({ refund: { amount: total, status: 'pending' } });

    expect(await deliver('refund.succeeded', { id: 're_2', payment: paymentId, amount: total, reference: id })).toBe(
      204,
    );
    expect(await read(id)).toMatchObject({ refund: { amount: total, status: 'refunded' } });
  });

  it('keeps a refund that succeeded refunded, whatever a later refund.failed says', async () => {
    const { id, paymentId, total } = await booking();
    await cancelAs(id, host.token);
    await app.runJobs();
    await deliver('refund.succeeded', { id: 're_1', payment: paymentId, amount: total, reference: id });

    expect(await deliver('refund.failed', { id: 're_1', payment: paymentId, amount: total, reference: id })).toBe(204);
    expect((await read(id)).refund).toEqual({ amount: total, status: 'refunded' });
  });

  it('refunds a payment that succeeds after its booking was cancelled, for the refundable amount', async () => {
    const { id, paymentId, total } = await booking({ paid: 'pending' });
    await cancelAs(id, host.token);
    expect((await read(id)).refund).toEqual({ amount: total, status: 'owed' });

    expect(await deliver('payment.succeeded', { id: paymentId, fee: 300 })).toBe(204);
    await app.runJobs();

    expect(provider.calls.map(call => [call.body.payment, call.body.amount])).toEqual([[paymentId, total]]);
    expect(await read(id)).toMatchObject({ refund: { amount: total, status: 'pending' }, payment: { status: 'paid' } });
  });

  it('changes nothing for a refund event about a refund it did not keep, and refuses one that names no refund', async () => {
    const { id, total } = await booking();
    await cancelAs(id, host.token);

    expect(await deliver('refund.succeeded', { id: 're_unknown', amount: total })).toBe(204);
    expect(await read(id)).toMatchObject({ refund: { amount: total, status: 'owed' }, payment: { refunded: 0 } });
    expect(await deliver('refund.succeeded', { amount: total })).toBe(400);
    expect(await deliver('refund.failed', {})).toBe(400);
  });
});
