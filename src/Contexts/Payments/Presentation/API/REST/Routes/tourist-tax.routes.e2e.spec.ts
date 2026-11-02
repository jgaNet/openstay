import { createHmac } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/** A day, `days` from today in UTC (YYYY-MM-DD): a stay must start within the listing's booking window, so the fixtures are always in it. */
const ahead = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/**
 * The tourist tax a host collected per city over a month: what the provider confirmed the bookings paid, by the check-in of each
 * booking; a booking never paid counts nothing, and a cancelled one counts what was not refunded of its tax (docs/adr/0040-tourist-tax-collected.md).
 * The provider is played here, and the sweeps run when the test asks.
 */
describe('the tourist tax collected over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];
  let provider: Server | undefined;
  const SECRET = 'whsec-tourist-tax-e2e';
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
    dir = mkdtempSync(join(tmpdir(), 'openstay-tourist-tax-e2e-'));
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
    process.env.TOKEN_SECRET = 'tourist-tax-e2e-secret';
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

  const taxedListing = async (api: string, token: string, city: string, perGuestPerNight: number) => {
    const drafted = await call(
      api,
      'POST',
      '/listings',
      {
        title: `A place in ${city}`,
        city,
        capacity: 4,
        nightlyPrice: 10000,
        cleaningFee: 2500,
        cancellationPolicy: 'moderate',
      },
      token,
    );
    expect(drafted.status).toBe(201);
    expect(
      (await call(api, 'PUT', `/listings/${drafted.body.id}/tourist-tax`, { perGuestPerNight }, token)).status,
    ).toBe(204);
    expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token)).status).toBe(204);
    return drafted.body.id as string;
  };

  const taxCollected = (api: string, token: string | undefined, month: string) =>
    call(api, 'GET', `/hosts/me/tourist-tax?month=${month}`, undefined, token);

  // The stay checks in `ahead(40)`, two nights, for two guests: a tax of 2 guests x 2 nights x the tax per guest and night.
  const month = ahead(40).slice(0, 7);

  it('answers what the paid bookings collected per city, in alphabetical order, and nothing for a month without any', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'tax-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'tax-traveller@example.test', ['traveller']);
    const porto = await taxedListing(api, host, 'Porto', 100);
    const lisbon = await taxedListing(api, host, 'Lisbon', 200);
    const unpaid = await taxedListing(api, host, 'Coimbra', 300);

    const portoBooking = (await bookStay(api, traveller, porto, 40, 42)).body.id as string;
    const lisbonBooking = (await bookStay(api, traveller, lisbon, 40, 42)).body.id as string;
    const unpaidBooking = (await bookStay(api, traveller, unpaid, 40, 42)).body.id as string;
    await pay(api, traveller, portoBooking, (await readBooking(api, traveller, portoBooking)).body.total);
    await pay(api, traveller, lisbonBooking, (await readBooking(api, traveller, lisbonBooking)).body.total);
    expect((await readBooking(api, traveller, unpaidBooking)).body.payment.status).not.toBe('paid');

    const answer = await taxCollected(api, host, month);
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual([
      { city: 'Lisbon', collected: 800 },
      { city: 'Porto', collected: 400 },
    ]);

    expect((await taxCollected(api, host, '2000-01')).body).toEqual([]);
  });

  it('counts a cancelled booking what was not refunded of its tax, and nothing once the provider gave it back', async () => {
    const { api, refundSweep } = await boot();
    const host = await tokenFor(api, 'tax-cancel-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'tax-cancel-traveller@example.test', ['traveller']);
    const id = await taxedListing(api, host, 'Lisbon', 200);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const total = (await readBooking(api, traveller, bookingId)).body.total as number;
    const providerPayment = await pay(api, traveller, bookingId, total);
    expect((await taxCollected(api, host, month)).body).toEqual([{ city: 'Lisbon', collected: 800 }]);

    // Cancelled more than five days before the stay, the traveller gets all of it back: the tax with it. Until the provider
    // says so, the tax is still collected.
    expect((await call(api, 'POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe(204);
    let asked = 0;
    for (let attempt = 0; attempt < 100 && asked === 0; attempt++) {
      asked = await refundSweep();
      if (asked === 0) await new Promise(resolve => setTimeout(resolve, 40));
    }
    expect(asked).toBe(1);
    expect((await taxCollected(api, host, month)).body).toEqual([{ city: 'Lisbon', collected: 800 }]);

    await webhook(
      api,
      'refund.succeeded',
      { id: 're_1', payment: providerPayment, amount: total, reference: bookingId, status: 'succeeded' },
      'evt_refund_tax_1',
    );
    expect((await taxCollected(api, host, month)).body).toEqual([]);
  });

  it('is answered to a signed-in host alone, and a month that is not one is refused', async () => {
    const { api } = await boot();
    const host = await tokenFor(api, 'tax-refused-host@example.test', ['host']);

    expect((await taxCollected(api, undefined, month)).status).toBe(401);
    expect((await taxCollected(api, host, '2030-13')).status).toBe(400);
    expect((await taxCollected(api, host, 'February')).status).toBe(400);
  });
});
