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
 * Receipts over HTTP: the provider's word that a payment succeeded numbers its receipt, and a refund it gave back numbers its own;
 * the traveller reads them, the most recent first, and nobody else does (the receipts of Payments, the payments' own words).
 */
describe('receipts over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];
  let provider: Server | undefined;
  const SECRET = 'whsec-receipts-e2e';

  const startProvider = async () => {
    provider = createServer((request, response) => {
      let text = '';
      request.on('data', chunk => (text += chunk));
      request.on('end', () => {
        const body = text ? JSON.parse(text) : {};
        if (request.headers.authorization !== 'Bearer provider-key' || request.url !== '/payments') {
          response.statusCode = 401;
          response.end();
          return;
        }
        response.statusCode = 201;
        response.setHeader('content-type', 'application/json');
        response.end(
          JSON.stringify({
            id: `pay_${body.reference}`,
            amount: body.amount,
            reference: body.reference,
            status: 'requires_payment',
            payUrl: `https://provider.test/pay/${body.reference}`,
          }),
        );
      });
    });
    await new Promise<void>(resolve => provider!.listen(0, resolve));
    const { port } = provider.address() as { port: number };
    process.env.PAYMENT_PROVIDER_URL = `http://127.0.0.1:${port}`;
    process.env.PAYMENT_PROVIDER_KEY = 'provider-key';
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-receipts-e2e-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    await new Promise(resolve => (provider ? provider.close(resolve) : resolve(undefined)));
    provider = undefined;
    rmSync(dir, { recursive: true, force: true });
    for (const name of ['DATABASE_URL', 'PAYMENT_PROVIDER_URL', 'PAYMENT_PROVIDER_KEY', 'PAYMENT_WEBHOOK_SECRET']) {
      delete process.env[name];
    }
  });

  const boot = async (): Promise<string> => {
    await startProvider();
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'receipts-e2e-secret';
    process.env.PAYMENT_WEBHOOK_SECRET = SECRET;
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
  const webhook = async (api: string, type: string, data: Record<string, unknown>) => {
    const raw = JSON.stringify({
      id: `evt_${type}_${Math.random()}`,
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

  it('a payment and a refund that succeed are numbered, and the traveller reads them most recent first, and nobody else reads them', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'receipts-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'receipts-traveller@example.test', ['traveller']);
    const stranger = await tokenFor(api, 'receipts-stranger@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const due = await readPayment(api, traveller, bookingId);
    const paid = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    expect(paid.status).toBe(200);

    await webhook(api, 'payment.succeeded', {
      id: paid.body.paymentId,
      status: 'succeeded',
      amount: due.body.total,
      reference: bookingId,
      fee: 317,
      refunded: 0,
    });

    const afterPayment = await call(api, 'GET', '/receipts/mine', undefined, traveller);
    expect(afterPayment.status).toBe(200);
    expect(afterPayment.body).toEqual([
      { number: 1, kind: 'payment', bookingId, amount: due.body.total, at: expect.any(String) },
    ]);

    const refund = await call(
      api,
      'POST',
      `/bookings/${bookingId}/refunds`,
      { amount: 1000, reason: 'Late check-in' },
      host,
    );
    expect(refund.status).toBe(201);
    const refunded = await webhook(api, 'refund.succeeded', {
      id: 're_receipts_1',
      payment: paid.body.paymentId,
      amount: 1000,
    });
    expect(refunded.status).toBe(200);

    const afterRefund = await call(api, 'GET', '/receipts/mine', undefined, traveller);
    expect(afterRefund.body).toEqual([
      { number: 2, kind: 'refund', bookingId, amount: 1000, at: expect.any(String) },
      { number: 1, kind: 'payment', bookingId, amount: due.body.total, at: expect.any(String) },
    ]);

    expect((await call(api, 'GET', '/receipts/mine', undefined, host)).body).toEqual([]);
    expect((await call(api, 'GET', '/receipts/mine', undefined, stranger)).body).toEqual([]);
    expect((await call(api, 'GET', '/receipts/mine')).status).toBe(401);
  });
});
