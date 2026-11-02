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
 * A host's statement: every movement of money of its bookings, when the provider said it happened, the oldest first, and the balance
 * at the end of the range (docs/adr/0037-the-host-statement.md). Only what the provider confirmed is on it: a payout or a refund still
 * pending is not. The provider is played here, and the sweeps run when the test asks.
 */
describe('the host statement over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];
  let provider: Server | undefined;
  const SECRET = 'whsec-statement-e2e';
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
    dir = mkdtempSync(join(tmpdir(), 'openstay-statement-e2e-'));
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
    process.env.TOKEN_SECRET = 'statement-e2e-secret';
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

  /** The traveller pays the booking, and the provider says it succeeded with a fee of 300 cents. Returns the provider's payment id. */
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
    return started.body.paymentId as string;
  };

  const statement = (api: string, token: string | undefined, from: string, to: string) =>
    call(api, 'GET', `/hosts/me/statement?from=${from}&to=${to}`, undefined, token);

  it('lists what the provider confirmed, the charge before its fee, a payout and a refund once the provider says they are done, and the balance', async () => {
    const { api, payoutSweep, refundSweep } = await boot();
    const host = await tokenFor(api, 'statement-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'statement-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const total = (await readBooking(api, traveller, bookingId)).body.total as number;
    const providerPayment = await pay(api, traveller, bookingId, total);

    const window = [ahead(-1), ahead(2)] as const;
    const charged = await statement(api, host, ...window);
    expect(charged.status).toBe(200);
    expect(charged.body).toEqual({
      lines: [
        { at: expect.any(String), type: 'charge', bookingId, amount: total },
        { at: expect.any(String), type: 'fee', bookingId, amount: -300 },
      ],
      balance: total - 300,
    });

    // The payout is asked, and pending: not yet on the statement.
    await call(api, 'POST', '/hosts/me/payout-account', undefined, host);
    await webhook(api, 'account.updated', { id: 'acct_1', status: 'enabled' }, 'evt_enabled');
    expect(await payoutSweep(startOf(ahead(40)))).toBe(1);
    expect((await statement(api, host, ...window)).body.lines).toHaveLength(2);

    // The provider says it was paid: it is on the statement, as money leaving the host.
    await webhook(
      api,
      'payout.paid',
      { id: 'po_1', account: 'acct_1', amount: total - 300, reference: bookingId, status: 'paid' },
      'evt_paid_1',
    );
    const paid = await statement(api, host, ...window);
    expect(paid.body.lines.map((line: { type: string }) => line.type)).toEqual(['charge', 'fee', 'payout']);
    expect(paid.body.lines[2]).toMatchObject({ bookingId, amount: -(total - 300) });
    expect(paid.body.balance).toBe(0);

    // A refund the host makes is asked of the provider, and pending: not on the statement until the provider says it succeeded.
    expect(
      (await call(api, 'POST', `/bookings/${bookingId}/refunds`, { amount: 5000, reason: 'Late' }, host)).status,
    ).toBe(201);
    expect(await refundSweep()).toBe(1);
    expect(refunds).toEqual([{ payment: providerPayment, amount: 5000, reference: bookingId }]);
    expect((await statement(api, host, ...window)).body.balance).toBe(0);

    await webhook(
      api,
      'refund.succeeded',
      { id: 're_1', payment: providerPayment, amount: 5000, reference: bookingId, status: 'succeeded' },
      'evt_refund_1',
    );
    const refunded = await statement(api, host, ...window);
    expect(refunded.body.lines.map((line: { type: string; amount: number }) => [line.type, line.amount])).toEqual([
      ['charge', total],
      ['fee', -300],
      ['payout', -(total - 300)],
      ['refund', -5000],
    ]);
    expect(refunded.body.balance).toBe(-5000);

    // The range runs to the day before `to`: today's lines are in the range that ends tomorrow, and the balance at its end is all of them.
    expect((await statement(api, host, ahead(0), ahead(1))).body.lines).toHaveLength(4);
    expect((await statement(api, host, ahead(0), ahead(1))).body.balance).toBe(-5000);
    // A range ending today holds none of today's lines, so its balance is what came before today: nothing.
    expect((await statement(api, host, ahead(-1), ahead(0))).body).toEqual({ lines: [], balance: 0 });

    // A traveller hosts nothing: no line, and a balance of zero.
    expect((await statement(api, traveller, ...window)).body).toEqual({ lines: [], balance: 0 });
  });

  it('refuses a range that is not one, and a statement to nobody', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'statement-host2@example.test', ['host']);

    expect((await statement(api, host, ahead(2), ahead(1))).status).toBe(400);
    expect((await statement(api, host, ahead(1), ahead(1))).status).toBe(400);
    expect((await statement(api, host, '2026-13-01', ahead(1))).status).toBe(400);
    expect((await statement(api, host, 'soon', ahead(1))).status).toBe(400);
    expect((await statement(api, undefined, ahead(-1), ahead(1))).status).toBe(401);
  });
});
