import { testDatabaseUrl } from '../testing/test-database';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { Application, createApplication } from '../app';
import { openDatabase } from '../database';
import { PaymentStore } from './payment-store';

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

/**
 * The payment provider as a test double. It opens a payment for each idempotency key, and a refund for each key, as the
 * provider does, and gives the same one back for a key it has answered. It refuses no refund.
 */
async function startProvider(): Promise<{ url: string; close(): Promise<void> }> {
  const byKey = new Map<string, Body>();
  let nextPayment = 1;
  let nextRefund = 1;
  const server: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const body = JSON.parse(raw);
      const key = String(request.headers['idempotency-key']);
      const answer = (status: number, json: unknown) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(json));
      };
      const opening = (kind: string, make: () => Body): Body => {
        if (!byKey.has(`${kind}:${key}`)) {
          byKey.set(`${kind}:${key}`, make());
        }
        return byKey.get(`${kind}:${key}`);
      };
      if (request.url === '/payments') {
        return answer(
          201,
          opening('pay', () => {
            const id = `pay_${nextPayment++}`;
            return { id, status: 'requires_payment', payUrl: `https://pay.provider.example/${id}` };
          }),
        );
      }
      if (request.url === '/refunds') {
        return answer(
          201,
          opening('refund', () => ({
            id: `re_${nextRefund++}`,
            payment: body.payment,
            amount: body.amount,
            reference: body.reference,
            status: 'pending',
          })),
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

describe('receipts of the money that moved', () => {
  let databaseUrl: string;
  let app: Application;
  let provider: { url: string; close(): Promise<void> };
  let host: { id: string; token: string };
  let traveller: { id: string; token: string };

  beforeEach(async () => {
    databaseUrl = await testDatabaseUrl();
    provider = await startProvider();
    app = await createApplication({
      databaseUrl,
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

  async function send(method: string, path: string, body?: unknown, token?: string, server = app) {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${server.address}/${server.apiPrefix}${path}`, {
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

  /** A signed webhook with `type` and `data`, under the event id `id` (a new one unless given): answers its status. */
  async function deliver(
    type: string,
    data: unknown,
    id = `evt_receipt_${++eventCount}`,
    server = app,
  ): Promise<number> {
    const body = JSON.stringify({ id, type, created: Math.floor(Date.now() / 1000), data });
    const response = await fetch(`${server.address}/${server.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: signed(body),
      body,
    });
    return response.status;
  }

  /** The receipts the traveller lists, as the API gives them. */
  const receiptsOf = async (token: string = traveller.token): Promise<Body[]> =>
    (await send('GET', '/receipts/mine', undefined, token)).body;

  /** An instant booking of the traveller's, paid through the provider: its payment is asked, and not yet said to succeed. */
  async function pendingBooking(): Promise<{ id: string; paymentId: string; total: number }> {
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
    const paid = await send('POST', `/bookings/${bookingId}/pay`, undefined, traveller.token);
    expect(paid.status).toBe(201);
    const total = (await send('GET', `/bookings/${bookingId}`, undefined, traveller.token)).body.total;
    return { id: bookingId, paymentId: paid.body.paymentId, total };
  }

  /** A pending booking whose payment the provider says went through, with `FEE`. */
  async function paidBooking(): Promise<{ id: string; paymentId: string; total: number }> {
    const booking = await pendingBooking();
    expect(await deliver('payment.succeeded', { id: booking.paymentId, fee: FEE })).toBe(204);
    return booking;
  }

  it('numbers a payment that succeeds from 1, and lists it for the traveller with its booking and amount', async () => {
    const { id, total } = await paidBooking();

    const receipts = await receiptsOf();
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toEqual({ number: 1, kind: 'payment', bookingId: id, amount: total, at: expect.any(String) });
    expect(Number.isNaN(Date.parse(receipts[0].at))).toBe(false);
  });

  it('numbers a refund that succeeds next, as a positive amount, and lists the most recent first', async () => {
    const { id, paymentId, total } = await paidBooking();
    expect((await send('POST', `/bookings/${id}/cancel`, undefined, host.token)).status).toBe(200);
    await app.runJobs();
    expect(await deliver('refund.succeeded', { id: 're_1', payment: paymentId, amount: total, reference: id })).toBe(
      204,
    );

    const receipts = await receiptsOf();
    expect(receipts.map(receipt => [receipt.number, receipt.kind, receipt.amount])).toEqual([
      [2, 'refund', total],
      [1, 'payment', total],
    ]);
    expect(receipts[0]).toMatchObject({ bookingId: id });
  });

  it('gives no receipt to a refund that fails, and numbers the one that succeeds after it with no gap', async () => {
    const { id, paymentId, total } = await paidBooking();
    await send('POST', `/bookings/${id}/cancel`, undefined, host.token);
    await app.runJobs();
    expect(await deliver('refund.failed', { id: 're_1', payment: paymentId, amount: total, reference: id })).toBe(204);
    expect((await receiptsOf()).map(receipt => receipt.number)).toEqual([1]);

    await app.runJobs();
    expect(await deliver('refund.succeeded', { id: 're_2', payment: paymentId, amount: total, reference: id })).toBe(
      204,
    );
    expect((await receiptsOf()).map(receipt => [receipt.number, receipt.kind])).toEqual([
      [2, 'refund'],
      [1, 'payment'],
    ]);
  });

  it('keeps one receipt per success: a delivery of the same event again, or of a new event for a payment that succeeded, adds none', async () => {
    const booking = await pendingBooking();
    const event = 'evt_once';
    expect(await deliver('payment.succeeded', { id: booking.paymentId, fee: FEE }, event)).toBe(204);
    expect(await deliver('payment.succeeded', { id: booking.paymentId, fee: FEE }, event)).toBe(204);
    expect(await deliver('payment.succeeded', { id: booking.paymentId, fee: FEE })).toBe(204);

    expect((await receiptsOf()).map(receipt => receipt.number)).toEqual([1]);
  });

  it('gives no receipt and spends no number on a success for a payment OpenStay does not know', async () => {
    expect(await deliver('payment.succeeded', { id: 'pay_unknown', fee: FEE })).toBe(204);
    expect(await receiptsOf()).toEqual([]);

    await paidBooking();
    expect((await receiptsOf()).map(receipt => receipt.number)).toEqual([1]);
  });

  it('numbers many payments that succeed at the same moment with no gap and no number given twice', async () => {
    const bookings = [];
    for (let index = 0; index < 6; index += 1) {
      bookings.push(await pendingBooking());
    }

    const statuses = await Promise.all(
      bookings.map(booking => deliver('payment.succeeded', { id: booking.paymentId, fee: FEE })),
    );

    expect(statuses).toEqual([204, 204, 204, 204, 204, 204]);
    const numbers = (await receiptsOf()).map(receipt => receipt.number);
    expect(numbers.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('numbers successes handled by two servers on one database with no gap and no number given twice', async () => {
    const other = await createApplication({
      databaseUrl,
      jobsIntervalSeconds: 3600,
      paymentProviderUrl: provider.url,
      paymentProviderKey: 'sk_test_provider',
      paymentWebhookSecret: SECRET,
    });
    await other.start(0);
    try {
      const bookings = [];
      for (let index = 0; index < 6; index += 1) {
        bookings.push(await pendingBooking());
      }

      // Each server handles half of them, all at once.
      const statuses = await Promise.all(
        bookings.map((booking, index) =>
          deliver('payment.succeeded', { id: booking.paymentId, fee: FEE }, undefined, index % 2 === 0 ? app : other),
        ),
      );

      expect(statuses).toEqual([204, 204, 204, 204, 204, 204]);
      const numbers = (await receiptsOf()).map(receipt => receipt.number);
      expect(numbers.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    } finally {
      await other.stop();
    }
  });

  it('numbers nothing for a success that is undone by a crash, so the next receipt is still 1', async () => {
    const booking = await pendingBooking();
    const db = await openDatabase(databaseUrl);
    try {
      await expect(
        db.transaction(async () => {
          await new PaymentStore(db).markSucceeded(booking.paymentId, FEE, new Date().toISOString());
          throw new Error('the server stopped');
        }),
      ).rejects.toThrow('the server stopped');
    } finally {
      await db.close();
    }
    expect(await receiptsOf()).toEqual([]);

    expect(await deliver('payment.succeeded', { id: booking.paymentId, fee: FEE })).toBe(204);
    expect((await receiptsOf()).map(receipt => receipt.number)).toEqual([1]);
  });

  it('lists only the receipts of the bookings of the account that asks', async () => {
    await paidBooking();
    const stranger = await signIn('stranger@example.com', ['traveller']);

    expect(await receiptsOf(stranger.token)).toEqual([]);
    expect(await receiptsOf()).toHaveLength(1);
  });

  it('refuses a receipts list to an account that is not signed in', async () => {
    expect((await send('GET', '/receipts/mine')).status).toBe(401);
  });
});
