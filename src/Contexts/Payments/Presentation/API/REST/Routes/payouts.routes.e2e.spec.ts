import { createHmac } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/** Ahead of today by `days`: a stay must start within the listing's booking window, so the fixtures are always in it. */
const ahead = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** The start of a UTC date, as the sweep's clock: the day a stay checks in. */
const startOf = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

/**
 * A host is paid what a paid stay earned, once, after its check-in, through the provider, once the host's account is enabled
 * (docs/adr/0035-payouts-once-per-booking.md). The provider is played here, and the sweep runs at the moments it is asked for.
 */
describe('payouts over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];
  let provider: Server | undefined;
  const SECRET = 'whsec-payouts-e2e';
  const payments: Array<{ amount: number; reference: string }> = [];
  const payouts: Array<{ account: string; amount: number; reference: string; key?: string }> = [];
  let accounts = 0;

  const startProvider = async () => {
    const byKey = new Map<string, Record<string, unknown>>();
    provider = createServer((request, response) => {
      let text = '';
      request.on('data', chunk => (text += chunk));
      request.on('end', () => {
        const key = request.headers['idempotency-key'] as string | undefined;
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
          payments.push({ amount: body.amount, reference: body.reference });
          const id = `pay_${payments.length}`;
          return answer(201, {
            id,
            amount: body.amount,
            status: 'requires_payment',
            payUrl: `https://provider.test/pay/${id}`,
          });
        }
        if (request.url === '/payouts') {
          payouts.push({ account: body.account, amount: body.amount, reference: body.reference, key });
          let payout = key ? byKey.get(key) : undefined;
          if (!payout) {
            payout = {
              id: `po_${payouts.length}`,
              account: body.account,
              amount: body.amount,
              reference: body.reference,
              status: 'pending',
            };
            if (key) byKey.set(key, payout);
          }
          return answer(201, payout);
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
    dir = mkdtempSync(join(tmpdir(), 'openstay-payouts-e2e-'));
    payments.length = 0;
    payouts.length = 0;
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
    process.env.TOKEN_SECRET = 'payouts-e2e-secret';
    process.env.PAYMENT_WEBHOOK_SECRET = SECRET;
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const app = await createApplication({ logger });
    await app.start(0);
    apps.push(app);
    const { payoutsSweep } = await import('@Contexts/Payments/module.local');
    const sweep = (at: Date) => payoutsSweep.run(app.executionContext('test'), at);
    return { api: `${app.address}/${app.apiPrefix}`, sweep };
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

  /** A confirmed booking owes its payment at once, relayed from the outbox: the read waits for that, a short while. */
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

  /** The traveller pays the booking at the provider, which says it succeeded with a fee of 300 cents. */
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

  const enabled = async (api: string, host: string) => {
    const opened = await call(api, 'POST', '/hosts/me/payout-account', undefined, host);
    expect(opened.status).toBe(200);
    const accountId = `acct_${accounts}`;
    expect(
      (await webhook(api, 'account.updated', { id: accountId, status: 'enabled' }, `evt_enabled_${accountId}`)).status,
    ).toBe(200);
    return accountId;
  };

  it('pays the host once per booking, after its check-in and once its account is enabled, and reads it back to the host', async () => {
    const { api, sweep } = await boot();
    const host = await tokenFor(api, 'payout-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'payout-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const total = (await readBooking(api, traveller, bookingId)).body.total as number;
    await pay(api, traveller, bookingId, total);

    // Before the check-in begins, nothing is due, whatever the account says.
    await enabled(api, host);
    expect(await sweep(startOf(ahead(39)))).toBe(0);
    expect(payouts).toHaveLength(0);

    // The check-in has begun, but the account was enabled, so the payout is asked now, for the total less the fee.
    expect(await sweep(startOf(ahead(40)))).toBe(1);
    expect(payouts).toEqual([
      { account: 'acct_1', amount: total - 300, reference: bookingId, key: `payout:${bookingId}:0` },
    ]);

    // Asked again, the same booking is never paid a second time.
    expect(await sweep(startOf(ahead(41)))).toBe(0);
    expect(payouts).toHaveLength(1);

    const pending = await call(api, 'GET', '/hosts/me/payouts', undefined, host);
    expect(pending.status).toBe(200);
    expect(pending.body).toEqual([
      {
        id: expect.any(String),
        bookingIds: [bookingId],
        amount: total - 300,
        status: 'pending',
        at: expect.any(String),
      },
    ]);

    // Only the provider's word makes it paid.
    await webhook(
      api,
      'payout.paid',
      { id: 'po_1', account: 'acct_1', amount: total - 300, reference: bookingId, status: 'paid' },
      'evt_paid_1',
    );
    const paid = await call(api, 'GET', '/hosts/me/payouts', undefined, host);
    expect(paid.body[0].status).toBe('paid');
    expect(await sweep(startOf(ahead(41)))).toBe(0);
    expect(payouts).toHaveLength(1);

    // A traveller is paid nothing, and reads none.
    expect((await call(api, 'GET', '/hosts/me/payouts', undefined, traveller)).body).toEqual([]);
  });

  it('waits for the host to have an enabled account, and pays a failed payout by a new one', async () => {
    const { api, sweep } = await boot();
    const host = await tokenFor(api, 'payout-host2@example.test', ['host']);
    const traveller = await tokenFor(api, 'payout-traveller2@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const total = (await readBooking(api, traveller, bookingId)).body.total as number;
    await pay(api, traveller, bookingId, total);

    // No account yet: the booking is paid, the host is not, and nothing is asked.
    expect(await sweep(startOf(ahead(41)))).toBe(0);
    expect((await call(api, 'GET', '/hosts/me/payouts', undefined, host)).body).toEqual([]);

    // The account opened but not yet enabled: still nothing.
    await call(api, 'POST', '/hosts/me/payout-account', undefined, host);
    expect(await sweep(startOf(ahead(41)))).toBe(0);

    // Enabled: the payout is asked, and the provider failing it reads failed, and a new payout replaces it.
    await webhook(api, 'account.updated', { id: 'acct_1', status: 'enabled' }, 'evt_enabled_late');
    expect(await sweep(startOf(ahead(41)))).toBe(1);
    await webhook(
      api,
      'payout.failed',
      { id: 'po_1', account: 'acct_1', amount: total - 300, reference: bookingId, status: 'failed' },
      'evt_failed_1',
    );
    expect((await call(api, 'GET', '/hosts/me/payouts', undefined, host)).body[0].status).toBe('failed');

    // The account disabled again: what is due waits, nothing is asked.
    await webhook(api, 'account.updated', { id: 'acct_1', status: 'disabled' }, 'evt_disabled');
    expect(await sweep(startOf(ahead(41)))).toBe(0);
    expect(payouts).toHaveLength(1);

    // Enabled again: a new payout is opened and asked, the failed one stays failed.
    await webhook(api, 'account.updated', { id: 'acct_1', status: 'enabled' }, 'evt_enabled_again');
    expect(await sweep(startOf(ahead(41)))).toBe(1);
    expect(payouts.map(each => each.key)).toEqual([`payout:${bookingId}:0`, `payout:${bookingId}:1`]);
    const listed = (await call(api, 'GET', '/hosts/me/payouts', undefined, host)).body;
    expect(listed.map((each: { status: string }) => each.status).sort()).toEqual(['failed', 'pending']);
  });

  it('pays a weekly host everything due in one payout on their weekday, and chooses the schedule over the API', async () => {
    const { api, sweep } = await boot();
    const host = await tokenFor(api, 'payout-host3@example.test', ['host']);
    const traveller = await tokenFor(api, 'payout-traveller3@example.test', ['traveller']);
    const id = await listing(api, host);
    const first = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const second = (await bookStay(api, traveller, id, 45, 47)).body.id as string;
    const firstTotal = (await readBooking(api, traveller, first)).body.total as number;
    const secondTotal = (await readBooking(api, traveller, second)).body.total as number;
    await pay(api, traveller, first, firstTotal);
    await pay(api, traveller, second, secondTotal);

    // Daily until chosen; a schedule needs the account, a weekday, and a host.
    expect((await call(api, 'GET', '/hosts/me/payout-schedule', undefined, host)).body).toEqual({
      schedule: 'daily',
      weekday: null,
    });
    expect((await call(api, 'PUT', '/hosts/me/payout-schedule', { schedule: 'daily' }, host)).status).toBe(409);
    await enabled(api, host);
    expect((await call(api, 'PUT', '/hosts/me/payout-schedule', { schedule: 'weekly' }, host)).status).toBe(422);
    expect((await call(api, 'PUT', '/hosts/me/payout-schedule', { schedule: 'monthly' }, host)).status).toBe(422);
    expect((await call(api, 'PUT', '/hosts/me/payout-schedule', {}, host)).status).toBe(400);
    expect((await call(api, 'PUT', '/hosts/me/payout-schedule', { schedule: 'daily' }, traveller)).status).toBe(403);

    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const payday = startOf(ahead(50));
    const weekday = days[payday.getUTCDay()];
    const otherDay = startOf(ahead(51));
    expect((await call(api, 'PUT', '/hosts/me/payout-schedule', { schedule: 'weekly', weekday }, host)).status).toBe(
      204,
    );
    expect((await call(api, 'GET', '/hosts/me/payout-schedule', undefined, host)).body).toEqual({
      schedule: 'weekly',
      weekday,
    });

    // Not on the weekday: nothing is paid out. On it: one payout lists both bookings, under an id of OpenStay's own.
    expect(await sweep(otherDay)).toBe(0);
    expect(payouts).toHaveLength(0);
    expect(await sweep(payday)).toBe(1);
    const listed = (await call(api, 'GET', '/hosts/me/payouts', undefined, host)).body;
    expect(listed).toHaveLength(1);
    expect(listed[0].bookingIds.sort()).toEqual([first, second].sort());
    expect(payouts).toEqual([
      {
        account: 'acct_1',
        amount: firstTotal + secondTotal - 600,
        reference: listed[0].id,
        key: `payout:${listed[0].id}:0`,
      },
    ]);
    expect(await sweep(payday)).toBe(0);

    // The provider's word, by that reference, makes the whole payout paid; switching to daily pays nothing twice.
    await webhook(
      api,
      'payout.paid',
      { id: 'po_1', account: 'acct_1', amount: firstTotal + secondTotal - 600, reference: listed[0].id },
      'evt_paid_weekly',
    );
    expect((await call(api, 'GET', '/hosts/me/payouts', undefined, host)).body[0].status).toBe('paid');
    await call(api, 'PUT', '/hosts/me/payout-schedule', { schedule: 'daily' }, host);
    expect(await sweep(otherDay)).toBe(0);
    expect(payouts).toHaveLength(1);
  });
});
