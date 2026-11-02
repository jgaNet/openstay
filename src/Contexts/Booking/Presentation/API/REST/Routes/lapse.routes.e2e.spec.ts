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
 * A booking nobody pays lapses by itself, its nights are free again, and a payment that comes too late is refunded in full
 * at the provider, asked again while the provider refuses (docs/adr/0032-unpaid-bookings-lapse.md).
 */
describe('an unpaid booking lapses over the API', () => {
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
          response.end(JSON.stringify({ id: 're_1', status: 'succeeded' }));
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
    process.env.PAYMENT_TTL_SECONDS = '1';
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

  it('a booking nobody pays lapses: it shows its deadline, its history says so, its nights are free, and it cannot be paid', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'lapse-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'lapse-traveller@example.test', ['traveller']);
    const other = await tokenFor(api, 'lapse-other@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;

    const due = await readPayment(api, traveller, bookingId);
    expect(due.body.status).toBe('confirmed');
    expect(due.body.payment.dueBy).toMatch(/^\d{4}-\d\d-\d\dT/);

    const lapsed = await eventually(
      () => call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller),
      read => read.body.status === 'lapsed',
    );
    expect(lapsed.body.status).toBe('lapsed');

    const history = await call(api, 'GET', `/bookings/${bookingId}/history`, undefined, traveller);
    expect(history.body.map((step: { status: string; by: string | null }) => [step.status, step.by])).toEqual([
      ['confirmed', null],
      ['lapsed', null],
    ]);

    expect((await call(api, 'POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe(409);
    expect((await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe(409);
    expect((await bookStay(api, other, id, 40, 42)).status).toBe(201);
  });

  it('a payment that succeeds after the lapse is refunded in full, asked again while the provider refuses, and the booking stays lapsed', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'late-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'late-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const due = await readPayment(api, traveller, bookingId);
    const started = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    expect(started.status).toBe(200);

    await eventually(
      () => call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller),
      read => read.body.status === 'lapsed',
    );
    // Let the payment's lapse be told too, then the provider takes the payment all the same.
    await new Promise(resolve => setTimeout(resolve, 300));
    refusals = 1;
    const received = await webhook(api, 'payment.succeeded', {
      id: started.body.paymentId,
      status: 'succeeded',
      amount: due.body.total,
      reference: bookingId,
      fee: 317,
    });
    expect(received.status).toBe(200);

    await eventually(
      async () => refunds.length,
      count => count >= 2,
    );
    expect(refunds.length).toBeGreaterThanOrEqual(2);
    expect(refunds[refunds.length - 1]).toMatchObject({ amount: due.body.total, reference: bookingId });

    const settled = refunds.length;
    await new Promise(resolve => setTimeout(resolve, 1500));
    expect(refunds).toHaveLength(settled);
    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body.status).toBe('lapsed');
  });
});
