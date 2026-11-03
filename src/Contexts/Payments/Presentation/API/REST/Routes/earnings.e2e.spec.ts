import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { createHmac } from 'node:crypto';

import { freshDatabaseUrl } from '@Bootstrap/Testing/freshDatabaseUrl';
import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * A host reads what their bookings moved each month of a year (feature 48, ADR 52): the charges, the provider's fees, the refunds and the
 * payouts, in the month the provider confirmed each, oldest month first, with only the months that moved money and positive amounts. A
 * year that is not a real year is refused; a host reads only their own bookings.
 */
const SECRET = 'whsec_earnings';
const DAY_MS = 86_400_000;
let app: FastifyApplication;
let api: string;
let provider: Server;
let payouts: import('@Contexts/Payments/Application/Sweeps/PayoutsSweep').PayoutsSweep;
let refunds: import('@Contexts/Payments/Application/Sweeps/RequestRefundsSweep').RequestRefundsSweep;
let opened = 0;
let started = 0;
const payoutAsks: { key: string; body: { account: string; amount: number; reference: string } }[] = [];
const refundAsks: { key: string; body: { payment: string; amount: number; reference: string } }[] = [];

beforeAll(async () => {
  provider = createServer((request, response) => {
    let data = '';
    request.on('data', chunk => (data += chunk));
    request.on('end', () => {
      const json = { 'content-type': 'application/json' };
      const key = String(request.headers['idempotency-key'] ?? '');
      const body = JSON.parse(data || '{}');
      if (request.url === '/payouts') {
        if (!payoutAsks.some(ask => ask.key === key)) payoutAsks.push({ key, body });
        const index = payoutAsks.findIndex(ask => ask.key === key) + 1;
        response.writeHead(201, json).end(
          JSON.stringify({
            id: `po_${index}`,
            account: body.account,
            amount: body.amount,
            reference: body.reference,
            status: 'pending',
          }),
        );
        return;
      }
      if (request.url === '/refunds') {
        refundAsks.push({ key, body });
        const id = `re_${refundAsks.length}`;
        response.writeHead(201, json).end(
          JSON.stringify({
            id,
            payment: body.payment,
            amount: body.amount,
            reference: body.reference,
            status: 'pending',
          }),
        );
        return;
      }
      if (request.url === '/accounts') {
        opened += 1;
        response.writeHead(201, json).end(
          JSON.stringify({
            id: `acct_${opened}`,
            status: 'pending',
            onboardingUrl: `https://provider.test/onboard/acct_${opened}`,
          }),
        );
        return;
      }
      started += 1;
      const id = `pay_${started}`;
      response.writeHead(201, json).end(
        JSON.stringify({
          id,
          amount: body.amount,
          reference: body.reference,
          status: 'requires_payment',
          payUrl: `https://provider.test/pay/${id}`,
        }),
      );
    });
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
  const { port } = provider.address() as AddressInfo;

  process.env.DATABASE_URL = await freshDatabaseUrl();
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  const { createPayoutsSweep, createRequestRefundsSweep } = await import('@Contexts/Payments/module.local');
  payouts = createPayoutsSweep({ providerUrl: `http://127.0.0.1:${port}`, providerKey: 'key_test' });
  refunds = createRequestRefundsSweep({ providerUrl: `http://127.0.0.1:${port}`, providerKey: 'key_test' });
  app = await createApplication({
    paymentProviderUrl: `http://127.0.0.1:${port}`,
    paymentProviderKey: 'key_test',
    paymentWebhookSecret: SECRET,
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  provider.close();
});

const dayFromToday = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
const now = () => Math.floor(Date.now() / 1000);
/** The provider's `created` (epoch seconds) for a day of a given UTC month. */
const on = (year: number, month: number, day: number) => Math.floor(Date.UTC(year, month - 1, day, 12) / 1000);
/** The sweeps as the jobs timer runs them, at a time after the stay has begun. */
const afterCheckIn = () => new Date(Date.now() + 3 * DAY_MS);

const thisYear = new Date().getUTCFullYear();
const thisMonth = new Date().toISOString().slice(0, 7);

async function call(method: string, path: string, body?: unknown, token?: string) {
  return fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function outcome(operationId: string, token?: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const response = await fetch(`${api}/operations/${operationId}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const body = await response.json();
    if (body.status !== 'PENDING') return body;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('the operation never ended');
}

async function command(method: string, path: string, body?: unknown, token?: string) {
  const response = await call(method, path, body, token);
  expect(response.status).toBe(202);
  return outcome((await response.json()).operationId, token);
}

async function accountWith(email: string, roles: string[]): Promise<string> {
  expect((await command('POST', '/accounts', { email, password: 'correct horse', roles })).status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  return token;
}

/** Sends a signed webhook and waits for the operation that applies it, so the next read sees its effect. */
async function deliver(event: object) {
  const body = JSON.stringify(event);
  const t = now();
  const signature = createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex');
  const response = await fetch(`${api}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` },
    body,
  });
  expect(response.status).toBe(202);
  return outcome((await response.json()).operationId);
}

/** A host opens the account with the provider, and the provider enables it: the host can be paid. */
async function enabledAccount(host: string): Promise<void> {
  expect((await command('POST', '/hosts/me/payout-account', undefined, host)).status).toBe('SUCCESS');
  const account = await (await call('GET', '/hosts/me/payout-account', undefined, host)).json();
  const done = await deliver({
    id: `evt_enable_${account.id}`,
    type: 'account.updated',
    created: now(),
    data: { id: account.id, status: 'enabled' },
  });
  expect(done.status).toBe('SUCCESS');
}

/**
 * A listing and a booking of it, paid by the traveller at `fee`, the provider confirming the payment at `created`. Answers the booking
 * and the total it was paid at.
 */
async function paidStay(host: string, traveller: string, fee: number, created: number) {
  const listing = await command(
    'POST',
    '/listings',
    {
      title: 'Stone cottage',
      city: 'Coimbra',
      capacity: 2,
      nightlyPrice: 18000,
      cleaningFee: 0,
      cancellationPolicy: 'moderate',
    },
    host,
  );
  const listingId = listing.result as string;
  expect((await command('POST', `/listings/${listingId}/publish`, undefined, host)).status).toBe('SUCCESS');
  const quoted = await command(
    'POST',
    '/quotes',
    { listingId, checkIn: dayFromToday(2), checkOut: dayFromToday(4), guests: 2 },
    traveller,
  );
  const bookingId = (await command('POST', '/bookings', { quoteId: quoted.result }, traveller)).result as string;
  const total = (await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json()).total as number;

  const started = await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller);
  const providerPaymentId = (started.result as { paymentId: string }).paymentId;
  const done = await deliver({
    id: `evt_paid_${providerPaymentId}`,
    type: 'payment.succeeded',
    created,
    data: { id: providerPaymentId, reference: bookingId, amount: total, fee },
  });
  expect(done.status).toBe('SUCCESS');
  return { bookingId, total };
}

async function earnings(token: string | undefined, year: string) {
  return call('GET', `/hosts/me/earnings?year=${year}`, undefined, token);
}

type Earnings = { month: string; charged: number; fees: number; refunded: number; paidOut: number }[];

async function shown(token: string, year: number): Promise<Earnings> {
  const response = await earnings(token, String(year));
  expect(response.status).toBe(200);
  return (await response.json()) as Earnings;
}

describe("a host's earnings by month", () => {
  it('answers each month the provider confirmed money moved in, oldest first, with positive amounts', async () => {
    const host = await accountWith('ana.earnings@example.org', ['host']);
    const traveller = await accountWith('bruno.earnings@example.org', ['traveller']);
    await enabledAccount(host);
    const lastYear = thisYear - 1;

    // Last year: a stay in March, paid and not yet paid out, and a stay in June, paid out once the provider says so.
    const march = await paidStay(host, traveller, 200, on(lastYear, 3, 10));
    const june = await paidStay(host, traveller, 300, on(lastYear, 6, 10));
    // This year: a stay paid now, and a stay paid now that is refunded in part.
    const today = await paidStay(host, traveller, 300, now());
    const refunded = await paidStay(host, traveller, 300, now());

    expect(await shown(host, lastYear)).toEqual([
      { month: `${lastYear}-03`, charged: march.total, fees: 200, refunded: 0, paidOut: 0 },
      { month: `${lastYear}-06`, charged: june.total, fees: 300, refunded: 0, paidOut: 0 },
    ]);

    expect(
      (
        await command(
          'POST',
          `/bookings/${refunded.bookingId}/refunds`,
          { amount: 5000, reason: 'Late check-out' },
          host,
        )
      ).status,
    ).toBe('SUCCESS');
    expect(await refunds.run(app.executionContext('earnings-refund'))).toBe(1);
    const refundId = `re_${refundAsks.findIndex(ask => ask.body.reference === refunded.bookingId) + 1}`;
    expect(
      (
        await deliver({
          id: `evt_refund_${refundId}`,
          type: 'refund.succeeded',
          created: now(),
          data: { id: refundId, reference: refunded.bookingId, amount: 5000, status: 'succeeded' },
        })
      ).status,
    ).toBe('SUCCESS');

    // The sweep asks for the payouts; until the provider says a June payout was paid, it is not paid out.
    expect(await payouts.run(app.executionContext('earnings-payout'), afterCheckIn())).toBeGreaterThanOrEqual(1);
    const payoutId = `po_${payoutAsks.findIndex(ask => ask.body.reference === june.bookingId) + 1}`;
    expect(
      (
        await deliver({
          id: `evt_po_paid_${payoutId}`,
          type: 'payout.paid',
          created: on(lastYear, 6, 12),
          data: { id: payoutId },
        })
      ).status,
    ).toBe('SUCCESS');

    expect(await shown(host, lastYear)).toEqual([
      { month: `${lastYear}-03`, charged: march.total, fees: 200, refunded: 0, paidOut: 0 },
      { month: `${lastYear}-06`, charged: june.total, fees: 300, refunded: 0, paidOut: june.total - 300 },
    ]);
    expect(await shown(host, thisYear)).toEqual([
      {
        month: thisMonth,
        charged: today.total + refunded.total,
        fees: 600,
        refunded: 5000,
        paidOut: 0,
      },
    ]);
  });

  it('shows a host only the months of their own bookings, and nothing for a year with no movement', async () => {
    const host = await accountWith('carla.earnings@example.org', ['host']);
    const stranger = await accountWith('diogo.earnings@example.org', ['host']);
    const traveller = await accountWith('elisa.earnings@example.org', ['traveller']);
    await paidStay(host, traveller, 300, now());

    expect(await shown(stranger, thisYear)).toEqual([]);
    expect(await shown(host, 2001)).toEqual([]);
  });

  it('refuses a year that is not a real year, and asks for a signed-in host', async () => {
    const host = await accountWith('filipe.earnings@example.org', ['host']);

    expect((await earnings(host, '26')).status).toBe(400);
    expect((await earnings(host, '0000')).status).toBe(400);
    expect((await earnings(host, '2026x')).status).toBe(400);
    expect((await call('GET', '/hosts/me/earnings', undefined, host)).status).toBe(400);
    expect((await earnings(undefined, String(thisYear))).status).toBe(401);
  });
});
