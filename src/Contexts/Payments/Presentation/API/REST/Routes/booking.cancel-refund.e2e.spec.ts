import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * A paid booking cancelled by its traveller is refunded what its cancellation says is refundable (feature 31, ADR 35): OpenStay asks the
 * provider for that amount with the booking as its reference, asks again while the provider refuses it, or says it failed, and the booking
 * reads `pending` and then `refunded` as the provider says so. A booking cancelled before it was paid owes its refund and is never asked
 * for it. The provider is a local server that opens payments and refunds as the real one would, and refuses the first refund asked for.
 */
const SECRET = 'whsec_cancel_refund';
let app: FastifyApplication;
let api: string;
let provider: Server;
let refunds: import('@Contexts/Payments/Application/Sweeps/RequestRefundsSweep').RequestRefundsSweep;
let opened = 0;
let refusalsLeft = 1;
const refundAsks: { key: string; body: { payment: string; amount: number; reference: string }; accepted: boolean }[] =
  [];

beforeAll(async () => {
  provider = createServer((request, response) => {
    let data = '';
    request.on('data', chunk => (data += chunk));
    request.on('end', () => {
      const json = { 'content-type': 'application/json' };
      const key = String(request.headers['idempotency-key'] ?? '');
      const body = JSON.parse(data);
      if (request.url === '/refunds') {
        const refused = refusalsLeft > 0;
        if (refused) refusalsLeft -= 1;
        refundAsks.push({ key, body, accepted: !refused });
        if (refused) {
          response.writeHead(400, json).end(JSON.stringify({ message: 'The amount exceeds what is left to refund' }));
          return;
        }
        const id = `re_${refundAsks.filter(ask => ask.accepted).length}`;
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
      opened += 1;
      const id = `pay_${opened}`;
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

  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'openstay-cancel-refund-')), 'openstay.sqlite');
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

const DAY_MS = 86_400_000;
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

/** A moderate-policy listing and a booking of it, `daysAhead` days from now: a traveller's booking is made and confirmed at once. */
async function bookedStay(host: string, traveller: string, title: string, daysAhead: number) {
  const created = await command(
    'POST',
    '/listings',
    { title, city: 'Porto', capacity: 2, nightlyPrice: 18000, cleaningFee: 0, cancellationPolicy: 'moderate' },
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
  const booked = await command('POST', '/bookings', { quoteId: quoted.result }, traveller);
  const bookingId = booked.result as string;
  const total = (await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json()).total as number;
  return { bookingId, total };
}

describe('a paid booking cancelled by its traveller', () => {
  it('is refunded what its cancellation says is refundable: asked again when refused and failed, pending, then refunded', async () => {
    const host = await accountWith('ana.cancel-refund@example.org', ['host']);
    const traveller = await accountWith('bruno.cancel-refund@example.org', ['traveller']);
    const { bookingId, total } = await bookedStay(host, traveller, 'River loft', 3);

    const started = await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    expect(started.status).toBe('SUCCESS');
    const providerPaymentId = (started.result as { paymentId: string }).paymentId;
    expect(
      (
        await deliver({
          id: 'evt_paid_before_cancel',
          type: 'payment.succeeded',
          created: now(),
          data: { id: providerPaymentId, reference: bookingId, amount: total, fee: 300 },
        })
      ).status,
    ).toBe('SUCCESS');

    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe('SUCCESS');
    const cancelled = await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json();
    expect(cancelled.status).toBe('cancelled');
    // Three days before check-in, a moderate policy gives back half the host's lines: less than the total, and owed until OpenStay asks.
    const refundable = cancelled.refund.amount as number;
    expect(refundable).toBeGreaterThan(0);
    expect(refundable).toBeLessThan(total);
    expect(cancelled.refund.status).toBe('owed');
    expect(cancelled.payment).toEqual(expect.objectContaining({ status: 'paid', refunded: 0 }));

    // The sweep asks for the refundable amount, with the booking as its reference. The first ask is refused, so the next run asks again.
    for (let attempt = 0; attempt < 100 && !refundAsks.some(ask => ask.accepted); attempt++) {
      await refunds.run(app.executionContext('refund-cancel-test'));
      if (!refundAsks.some(ask => ask.accepted)) await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(refundAsks).toHaveLength(2);
    expect(refundAsks[0].accepted).toBe(false);
    expect(refundAsks[1].body).toEqual({ payment: providerPaymentId, amount: refundable, reference: bookingId });
    expect(refundAsks[1].key).not.toBe(refundAsks[0].key);

    const pending = await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json();
    expect(pending.refund).toEqual({ amount: refundable, status: 'pending' });
    expect(pending.payment.refunded).toBe(0);

    // The provider's refund fails: it is owed again, and asked for again under a new key.
    await deliver({
      id: 'evt_cancel_refund_failed',
      type: 'refund.failed',
      created: now(),
      data: { id: 're_1', payment: providerPaymentId, amount: refundable, reference: bookingId, status: 'failed' },
    });
    const owedAgain = await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json();
    expect(owedAgain.refund.status).toBe('owed');
    expect(await refunds.run(app.executionContext('refund-cancel-again'))).toBe(1);
    expect(refundAsks).toHaveLength(3);
    expect(refundAsks[2].body.amount).toBe(refundable);

    // The provider's refund succeeds: nothing more is asked, and the booking reads refunded with what came back.
    await deliver({
      id: 'evt_cancel_refund_done',
      type: 'refund.succeeded',
      created: now(),
      data: { id: 're_2', payment: providerPaymentId, amount: refundable, reference: bookingId, status: 'succeeded' },
    });
    expect(await refunds.run(app.executionContext('refund-cancel-done'))).toBe(0);
    expect(refundAsks).toHaveLength(3);

    const after = await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json();
    expect(after.status).toBe('cancelled');
    expect(after.refund).toEqual({ amount: refundable, status: 'refunded' });
    expect(after.payment).toEqual(expect.objectContaining({ status: 'paid', refunded: refundable }));
  });

  it('owes its refund but is never asked for it when it was cancelled before it was paid, and takes no payment after', async () => {
    const host = await accountWith('ana.unpaid-cancel@example.org', ['host']);
    const traveller = await accountWith('bruno.unpaid-cancel@example.org', ['traveller']);
    const { bookingId } = await bookedStay(host, traveller, 'Harbour flat', 3);

    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe('SUCCESS');
    const cancelled = await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json();
    expect(cancelled.refund.status).toBe('owed');
    expect(cancelled.payment).toEqual(expect.objectContaining({ status: 'due', refunded: 0 }));

    // Payments hears of the cancellation through the bus, a moment after the command: a traveller who asks to pay is then refused.
    let refused = false;
    for (let attempt = 0; attempt < 100 && !refused; attempt++) {
      refused = (await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status === 'ERROR';
      if (!refused) await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(refused).toBe(true);

    const asksBefore = refundAsks.length;
    await refunds.run(app.executionContext('refund-unpaid-cancel'));
    expect(refundAsks.length).toBe(asksBefore);
    const still = await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json();
    expect(still.refund.status).toBe('owed');
  });
});
