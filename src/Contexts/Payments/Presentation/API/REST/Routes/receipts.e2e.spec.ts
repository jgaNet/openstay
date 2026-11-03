import { createHmac } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { freshDatabaseUrl } from '@Bootstrap/Testing/freshDatabaseUrl';
import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * A traveller lists their receipts (feature 46, ADR 50): each payment and each refund the provider confirmed is numbered from one across
 * OpenStay, with no gap and no number twice, in the order the provider's successes were handled, even when many succeed at once. The list
 * is the traveller's own, the most recent first; a traveller who is not signed in is refused.
 */
const SECRET = 'whsec_receipts';
const DAY_MS = 86_400_000;
let app: FastifyApplication;
let api: string;
let provider: Server;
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
  const { createRequestRefundsSweep } = await import('@Contexts/Payments/module.local');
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

/** A booking paid by the traveller and held at the provider until its success is delivered: the payment's id and total. */
async function awaitingPayment(host: string, traveller: string, daysAhead: number) {
  const created = await command(
    'POST',
    '/listings',
    {
      title: 'Harbour flat',
      city: 'Lisbon',
      capacity: 2,
      nightlyPrice: 18000,
      cleaningFee: 0,
      cancellationPolicy: 'moderate',
    },
    host,
  );
  const listingId = created.result as string;
  expect((await command('POST', `/listings/${listingId}/publish`, undefined, host)).status).toBe('SUCCESS');
  const quoted = await command(
    'POST',
    '/quotes',
    { listingId, checkIn: dayFromToday(daysAhead), checkOut: dayFromToday(daysAhead + 2), guests: 2 },
    traveller,
  );
  const bookingId = (await command('POST', '/bookings', { quoteId: quoted.result }, traveller)).result as string;
  const total = (await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json()).total as number;
  const started = await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller);
  const providerPaymentId = (started.result as { paymentId: string }).paymentId;
  return { bookingId, total, providerPaymentId };
}

/** The provider says the payment succeeded: the word is delivered and applied, and its outcome is answered. */
async function succeeded(payment: { bookingId: string; total: number; providerPaymentId: string }) {
  return deliver({
    id: `evt_paid_${payment.providerPaymentId}`,
    type: 'payment.succeeded',
    created: now(),
    data: { id: payment.providerPaymentId, reference: payment.bookingId, amount: payment.total, fee: 0 },
  });
}

type Receipt = { number: number; kind: string; bookingId: string; amount: number; at: string };

async function receiptsOf(token: string | undefined): Promise<{ status: number; body: unknown }> {
  const response = await call('GET', '/receipts/mine', undefined, token);
  return { status: response.status, body: await response.json() };
}

describe("a traveller's receipts", () => {
  it('numbers each payment and each refund that succeeds, from one, and lists them the most recent first', async () => {
    const host = await accountWith('ana.receipts@example.org', ['host']);
    const traveller = await accountWith('bruno.receipts@example.org', ['traveller']);

    const first = await awaitingPayment(host, traveller, 20);
    expect((await succeeded(first)).status).toBe('SUCCESS');
    const second = await awaitingPayment(host, traveller, 30);
    expect((await succeeded(second)).status).toBe('SUCCESS');

    // The host refunds part of the second stay; the provider confirms the refund, and that is a receipt too.
    expect(
      (await command('POST', `/bookings/${second.bookingId}/refunds`, { amount: 5000, reason: 'Late check-out' }, host))
        .status,
    ).toBe('SUCCESS');
    expect(await refunds.run(app.executionContext('receipts-refund'))).toBe(1);
    const refundId = `re_${refundAsks.findIndex(ask => ask.body.reference === second.bookingId) + 1}`;
    expect(
      (
        await deliver({
          id: `evt_refund_${refundId}`,
          type: 'refund.succeeded',
          created: now(),
          data: { id: refundId, reference: second.bookingId, amount: 5000, status: 'succeeded' },
        })
      ).status,
    ).toBe('SUCCESS');

    const listed = await receiptsOf(traveller);
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual([
      { number: 3, kind: 'refund', bookingId: second.bookingId, amount: 5000, at: expect.any(String) },
      { number: 2, kind: 'payment', bookingId: second.bookingId, amount: second.total, at: expect.any(String) },
      { number: 1, kind: 'payment', bookingId: first.bookingId, amount: first.total, at: expect.any(String) },
    ]);
  });

  it('gives many payments that succeed at the same moment consecutive numbers, with no gap and none twice', async () => {
    const host = await accountWith('ana.receipts.many@example.org', ['host']);
    const traveller = await accountWith('bruno.receipts.many@example.org', ['traveller']);
    const before = ((await receiptsOf(traveller)).body as Receipt[]).length;

    const payments = [];
    for (const days of [40, 42, 44, 46]) payments.push(await awaitingPayment(host, traveller, days));
    const done = await Promise.all(payments.map(succeeded));
    expect(done.every(outcome => outcome.status === 'SUCCESS')).toBe(true);

    const listed = (await receiptsOf(traveller)).body as Receipt[];
    const numbers = listed.map(receipt => receipt.number);
    expect(listed).toHaveLength(before + 4);
    // The most recent first: the numbers run down from the last, one by one, and none is given twice.
    const top = Math.max(...numbers);
    expect(numbers).toEqual([...numbers].sort((a, b) => b - a));
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(numbers.slice(0, 4)).toEqual([top, top - 1, top - 2, top - 3]);
    expect(numbers.slice(0, 4).sort((a, b) => a - b)).toEqual([top - 3, top - 2, top - 1, top]);
  });

  it('shows a traveller only their own receipts, and refuses one who is not signed in', async () => {
    const host = await accountWith('ana.receipts.own@example.org', ['host']);
    const mine = await accountWith('bruno.receipts.own@example.org', ['traveller']);
    const other = await accountWith('carla.receipts.own@example.org', ['traveller']);
    const stay = await awaitingPayment(host, mine, 60);
    expect((await succeeded(stay)).status).toBe('SUCCESS');

    const seen = (await receiptsOf(mine)).body as Receipt[];
    expect(seen.some(receipt => receipt.bookingId === stay.bookingId)).toBe(true);
    expect((await receiptsOf(other)).body).toEqual([]);
    expect((await receiptsOf(undefined)).status).toBe(401);
  });
});
