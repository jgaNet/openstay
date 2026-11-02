import { createHmac } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/** Ahead of today by `days`: a stay must start within the listing's booking window, so the fixtures are always in it. */
const ahead = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/**
 * A paid booking that is cancelled is refunded through the provider: owed, pending once the provider took the request, refunded
 * only when it says so; asked again while it refuses or says the refund failed. A booking never paid has nothing to refund
 * (docs/adr/0033-refunds-through-the-provider.md).
 */
describe('a cancelled booking is refunded through the provider over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];
  let provider: Server | undefined;
  const SECRET = 'whsec-pay-e2e';
  const payments: Array<{ amount: number; reference: string; key?: string }> = [];
  const refunds: Array<Record<string, unknown>> = [];
  let refusals = 0;

  const startProvider = async () => {
    const byKey = new Map<string, Record<string, unknown>>();
    provider = createServer((request, response) => {
      let text = '';
      request.on('data', chunk => (text += chunk));
      request.on('end', () => {
        const key = request.headers['idempotency-key'] as string | undefined;
        const body = text ? JSON.parse(text) : {};
        if (
          request.headers.authorization !== 'Bearer provider-key' ||
          !['/payments', '/refunds'].includes(request.url ?? '')
        ) {
          response.statusCode = 401;
          response.end();
          return;
        }
        if (request.url === '/refunds') {
          refunds.push(body);
          if (refusals > 0) {
            refusals--;
            response.statusCode = 500;
            response.end();
            return;
          }
          response.statusCode = 201;
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify({ id: `re_${refunds.length}`, ...body, status: 'pending' }));
          return;
        }
        payments.push({ amount: body.amount, reference: body.reference, key });
        let payment = key ? byKey.get(key) : undefined;
        if (!payment) {
          const id = `pay_${payments.length}`;
          payment = {
            id,
            amount: body.amount,
            reference: body.reference,
            status: 'requires_payment',
            payUrl: `https://provider.test/pay/${id}`,
          };
          if (key) byKey.set(key, payment);
        }
        response.statusCode = 201;
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify(payment));
      });
    });
    await new Promise<void>(resolve => provider!.listen(0, resolve));
    const { port } = provider.address() as { port: number };
    process.env.PAYMENT_PROVIDER_URL = `http://127.0.0.1:${port}`;
    process.env.PAYMENT_PROVIDER_KEY = 'provider-key';
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-pay-e2e-'));
    payments.length = 0;
    refunds.length = 0;
    refusals = 0;
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    await new Promise(resolve => (provider ? provider.close(resolve) : resolve(undefined)));
    provider = undefined;
    rmSync(dir, { recursive: true, force: true });
    for (const name of [
      'DATABASE_URL',
      'PAYMENT_TTL_SECONDS',
      'JOBS_INTERVAL_SECONDS',
      'PAYMENT_PROVIDER_URL',
      'PAYMENT_PROVIDER_KEY',
      'PAYMENT_WEBHOOK_SECRET',
    ]) {
      delete process.env[name];
    }
  });

  const boot = async (): Promise<string> => {
    await startProvider();
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'pay-e2e-secret';
    process.env.PAYMENT_WEBHOOK_SECRET = SECRET;
    process.env.JOBS_INTERVAL_SECONDS = '1';
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const app = await createApplication({ logger });
    await app.start(0);
    apps.push(app);
    return `${app.address}/${app.apiPrefix}`;
  };

  const call = async (api: string, method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  };

  /** A provider webhook, signed as the provider signs it: HMAC-SHA256 of `<t>.<body>`. */
  const webhook = async (
    api: string,
    type: string,
    data: Record<string, unknown>,
    eventId: string = `evt_${type}_${Math.random()}`,
  ) => {
    const raw = JSON.stringify({
      id: eventId,
      type,
      created: Math.floor(Date.now() / 1000),
      data,
    });
    const t = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', SECRET).update(`${t}.${raw}`).digest('hex');
    return fetch(`${api}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` },
      body: raw,
    });
  };

  const tokenFor = async (api: string, email: string, roles: string[]) => {
    await call(api, 'POST', '/accounts', { email, password: 'a long password', roles });
    const signedIn = await call(api, 'POST', '/accounts/login', { email, password: 'a long password' });
    return signedIn.body.token as string;
  };

  const listing = async (api: string, token: string) => {
    const drafted = await call(
      api,
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 4,
        nightlyPrice: 10000,
        cleaningFee: 2500,
        cancellationPolicy: 'moderate',
      },
      token,
    );
    expect(drafted.status).toBe(201);
    expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token)).status).toBe(204);
    return drafted.body.id as string;
  };

  const bookStay = async (api: string, token: string, listingId: string, from: number, to: number) => {
    const quoted = await call(
      api,
      'POST',
      '/quotes',
      { listingId, checkIn: ahead(from), checkOut: ahead(to), guests: 2 },
      token,
    );
    expect(quoted.status).toBe(201);
    return call(api, 'POST', '/bookings', { quoteId: quoted.body.id }, token);
  };

  /** A confirmed booking owes its payment at once, relayed from the outbox: the read waits for that, a short while. */
  const readPayment = async (api: string, token: string, bookingId: string) => {
    for (let attempt = 0; attempt < 50; attempt++) {
      const read = await call(api, 'GET', `/bookings/${bookingId}`, undefined, token);
      if (read.body.payment) return read;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    return call(api, 'GET', `/bookings/${bookingId}`, undefined, token);
  };

  const eventually = async <T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> => {
    let value = await read();
    for (let attempt = 0; attempt < 100 && !done(value); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      value = await read();
    }
    return value;
  };

  const pay = async (api: string, traveller: string, bookingId: string, total: number) => {
    await readPayment(api, traveller, bookingId);
    const started = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    expect(started.status).toBe(200);
    const providerPayment = started.body.paymentId as string;
    await webhook(api, 'payment.succeeded', { id: providerPayment, status: 'succeeded', amount: total, fee: 100 });
    await eventually(
      () => call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller),
      read => read.body.payment?.status === 'paid',
    );
    return providerPayment;
  };

  const readBooking = (api: string, token: string, bookingId: string) =>
    call(api, 'GET', `/bookings/${bookingId}`, undefined, token);

  it('refunds what is refundable: owed, pending once asked, refunded only on refund.succeeded; asked again on refusal and on refund.failed', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'refund-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'refund-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const total = (await readPayment(api, traveller, bookingId)).body.total as number;
    const providerPayment = await pay(api, traveller, bookingId, total);

    refusals = 1;
    const cancelled = await call(api, 'POST', `/bookings/${bookingId}/cancel`, undefined, traveller);
    expect(cancelled.status).toBe(204);

    const asked = await eventually(
      async () => refunds.length,
      count => count >= 2,
    );
    expect(asked).toBeGreaterThanOrEqual(2);
    const read = await eventually(
      () => readBooking(api, traveller, bookingId),
      r => r.body.refund?.status === 'pending',
    );
    const refundable = read.body.cancellation.refundable as number;
    expect(refundable).toBeGreaterThan(0);
    expect(refunds[refunds.length - 1]).toMatchObject({
      payment: providerPayment,
      amount: refundable,
      reference: bookingId,
    });
    expect(read.body.refund).toEqual({ amount: refundable, status: 'pending' });
    expect(read.body.payment.refunded).toBe(0);

    // The provider says the refund failed: it is owed again, and asked again as a new one.
    const before = refunds.length;
    await webhook(api, 'refund.failed', {
      id: `re_${before}`,
      payment: providerPayment,
      amount: refundable,
      reference: bookingId,
      status: 'failed',
    });
    await eventually(
      async () => refunds.length,
      count => count > before,
    );
    expect(refunds.length).toBe(before + 1);
    const again = await eventually(
      () => readBooking(api, traveller, bookingId),
      r => r.body.refund?.status === 'pending',
    );
    expect(again.body.payment.refunded).toBe(0);

    // Only the provider's word makes it refunded.
    const refundId = `re_${refunds.length}`;
    await webhook(api, 'refund.succeeded', {
      id: refundId,
      payment: providerPayment,
      amount: refundable,
      reference: bookingId,
      status: 'succeeded',
    });
    const done = await readBooking(api, traveller, bookingId);
    expect(done.body.refund).toEqual({ amount: refundable, status: 'refunded' });
    expect(done.body.payment.refunded).toBe(refundable);
    expect(done.body.status).toBe('cancelled');

    const settled = refunds.length;
    await new Promise(resolve => setTimeout(resolve, 1500));
    expect(refunds).toHaveLength(settled);
  });

  it('a booking never paid has nothing to refund: its refund stays owed and the provider is not asked', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'unpaid-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'unpaid-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    await readPayment(api, traveller, bookingId);

    expect((await call(api, 'POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe(204);
    await new Promise(resolve => setTimeout(resolve, 1500));

    const read = await readBooking(api, traveller, bookingId);
    expect(read.body.refund).toEqual({ amount: read.body.cancellation.refundable, status: 'owed' });
    expect(read.body.payment.refunded).toBe(0);
    expect(refunds).toHaveLength(0);
  });
});
