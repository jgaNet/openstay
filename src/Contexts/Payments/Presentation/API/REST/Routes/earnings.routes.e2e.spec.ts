import { createHmac } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/** A day, `days` from today in UTC (YYYY-MM-DD): a stay must start within the listing's booking window, so the fixtures are always in it. */
const ahead = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** The start of a UTC date, as the sweep's clock: the day a stay checks in. */
const startOf = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

/**
 * A host's earnings per month over a year: what was charged for its bookings, the provider's fees, the refunds and the payouts, each
 * by the month the provider said it happened (docs/adr/0049-earnings-by-month.md). The provider is played here, as the statement's spec plays it.
 */
describe('the host earnings over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];
  let provider: Server | undefined;
  const SECRET = 'whsec-earnings-e2e';
  const payouts: Array<{ amount: number; reference: string }> = [];
  const refunds: Array<{ payment: string; amount: number; reference: string }> = [];
  let accounts = 0;

  const startProvider = async () => {
    provider = createServer((request, response) => {
      let text = '';
      request.on('data', chunk => (text += chunk));
      request.on('end', () => {
        const body = text ? JSON.parse(text) : {};
        if (request.headers.authorization !== 'Bearer provider-key') {
          response.statusCode = 401;
          response.end();
          return;
        }
        const answer = (status: number, json: unknown) => {
          response.statusCode = status;
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify(json));
        };
        if (request.url === '/accounts') {
          accounts++;
          return answer(201, { id: `acct_${accounts}`, onboardingUrl: `https://provider.test/onboard/${accounts}` });
        }
        if (request.url === '/payments') {
          const id = `pay_${accounts}_${Math.random().toString(36).slice(2, 8)}`;
          return answer(201, {
            id,
            amount: body.amount,
            status: 'requires_payment',
            payUrl: `https://provider.test/pay/${id}`,
          });
        }
        if (request.url === '/payouts') {
          payouts.push({ amount: body.amount, reference: body.reference });
          return answer(201, { id: `po_${payouts.length}`, status: 'pending' });
        }
        if (request.url === '/refunds') {
          refunds.push({ payment: body.payment, amount: body.amount, reference: body.reference });
          return answer(201, { id: `re_${refunds.length}`, status: 'pending' });
        }
        response.statusCode = 404;
        response.end();
      });
    });
    await new Promise<void>(resolve => provider!.listen(0, resolve));
    const { port } = provider.address() as { port: number };
    process.env.PAYMENT_PROVIDER_URL = `http://127.0.0.1:${port}`;
    process.env.PAYMENT_PROVIDER_KEY = 'provider-key';
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-earnings-e2e-'));
    payouts.length = 0;
    refunds.length = 0;
    accounts = 0;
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

  const boot = async () => {
    await startProvider();
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'earnings-e2e-secret';
    process.env.PAYMENT_WEBHOOK_SECRET = SECRET;
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const app = await createApplication({ logger });
    await app.start(0);
    apps.push(app);
    const { payoutsSweep, owedRefundsSweep } = await import('@Contexts/Payments/module.local');
    return {
      api: `${app.address}/${app.apiPrefix}`,
      payoutSweep: (at: Date) => payoutsSweep.run(app.executionContext('test'), at),
      refundSweep: () => owedRefundsSweep.run(app.executionContext('test')),
    };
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

  /** A provider webhook, signed as the provider signs it: HMAC-SHA256 of `<t>.<body>`, its `created` the moment it is sent. */
  const webhook = (api: string, type: string, data: Record<string, unknown>, eventId: string) => {
    const raw = JSON.stringify({ id: eventId, type, created: Math.floor(Date.now() / 1000), data });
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

  /** A confirmed booking owes its payment once relayed from the outbox: the read waits for that, a short while. */
  const readBooking = async (
    api: string,
    token: string,
    bookingId: string,
    ready: (body: { payment?: { status: string } }) => boolean = () => true,
  ) => {
    let read = await call(api, 'GET', `/bookings/${bookingId}`, undefined, token);
    for (let attempt = 0; attempt < 100 && !(read.body.payment && ready(read.body)); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 40));
      read = await call(api, 'GET', `/bookings/${bookingId}`, undefined, token);
    }
    return read;
  };

  /** The traveller pays the booking, and the provider says it succeeded with a fee of 300 cents. */
  const pay = async (api: string, traveller: string, bookingId: string, total: number) => {
    await readBooking(api, traveller, bookingId);
    const started = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    expect(started.status).toBe(200);
    await webhook(
      api,
      'payment.succeeded',
      { id: started.body.paymentId, status: 'succeeded', amount: total, fee: 300 },
      `evt_pay_${bookingId}`,
    );
    await readBooking(api, traveller, bookingId, body => body.payment?.status === 'paid');
  };

  const earnings = (api: string, token: string | undefined, year: string) =>
    call(api, 'GET', `/hosts/me/earnings?year=${year}`, undefined, token);

  it('answers, per month, what was charged, the fee, what was refunded and what was paid out, and only the months with something', async () => {
    const { api, payoutSweep } = await boot();
    const host = await tokenFor(api, 'earnings-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'earnings-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const total = (await readBooking(api, traveller, bookingId)).body.total as number;
    await pay(api, traveller, bookingId, total);

    // The provider confirmed the charge and its fee this month: that month, and no other, has something.
    const year = ahead(0).slice(0, 4);
    const month = ahead(0).slice(0, 7);
    expect(await earnings(api, host, year)).toEqual({
      status: 200,
      body: [{ month, charged: total, fees: 300, refunded: 0, paidOut: 0 }],
    });

    // The payout is asked and pending: not yet counted. Once the provider says it was paid, it is.
    await call(api, 'POST', '/hosts/me/payout-account', undefined, host);
    await webhook(api, 'account.updated', { id: 'acct_1', status: 'enabled' }, 'evt_enabled');
    expect(await payoutSweep(startOf(ahead(40)))).toBe(1);
    expect((await earnings(api, host, year)).body[0].paidOut).toBe(0);
    await webhook(
      api,
      'payout.paid',
      { id: 'po_1', account: 'acct_1', amount: total - 300, reference: bookingId, status: 'paid' },
      'evt_paid_1',
    );
    expect((await earnings(api, host, year)).body).toEqual([
      { month, charged: total, fees: 300, refunded: 0, paidOut: total - 300 },
    ]);

    // Another year, and a traveller who hosts nothing, read no month.
    expect((await earnings(api, host, '1999')).body).toEqual([]);
    expect((await earnings(api, traveller, year)).body).toEqual([]);
  });

  it('refuses a year that is not one, and earnings to nobody', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'earnings-host2@example.test', ['host']);

    expect((await earnings(api, host, '26')).status).toBe(400);
    expect((await earnings(api, host, '2026-01')).status).toBe(400);
    expect((await earnings(api, host, 'soon')).status).toBe(400);
    expect((await earnings(api, undefined, ahead(0).slice(0, 4))).status).toBe(401);
  });
});
