import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * A payment that succeeds for a booking that lapsed is refunded in full (feature 30, ADR 34): OpenStay asks the provider for a refund of
 * the whole payment with the booking as its reference, and asks again while the provider refuses it, or says the refund failed. The
 * booking stays lapsed. The provider is a local server that opens payments and refunds as the real one would, and refuses the first
 * refund asked for. The sweeps are run here as the jobs timer would run them.
 */
const SECRET = 'whsec_refund';
const HOUR_MS = 3_600_000;
let app: FastifyApplication;
let api: string;
let provider: Server;
let lapse: typeof import('@Contexts/Booking/module.local').lapseUnpaidBookings;
let refunds: import('@Contexts/Payments/Application/Sweeps/RequestRefundsSweep').RequestRefundsSweep;
let createSweep: typeof import('@Contexts/Payments/module.local').createRequestRefundsSweep;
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

  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'openstay-refund-')), 'openstay.sqlite');
  process.env.PAYMENT_TTL_SECONDS = '3600';
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  ({ lapseUnpaidBookings: lapse } = await import('@Contexts/Booking/module.local'));
  ({ createRequestRefundsSweep: createSweep } = await import('@Contexts/Payments/module.local'));
  refunds = createSweep({ providerUrl: `http://127.0.0.1:${port}`, providerKey: 'key_test' });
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

describe('a payment that comes in for a lapsed booking', () => {
  it('is refunded in full, asked again while the provider refuses it, and the booking stays lapsed', async () => {
    const host = await accountWith('ana.refund@example.org', ['host']);
    const traveller = await accountWith('bruno.refund@example.org', ['traveller']);
    const created = await command(
      'POST',
      '/listings',
      {
        title: 'Quay flat',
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
      { listingId, checkIn: dayFromToday(30), checkOut: dayFromToday(32), guests: 2 },
      traveller,
    );
    const booked = await command('POST', '/bookings', { quoteId: quoted.result }, traveller);
    const bookingId = booked.result as string;
    const total = (await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json()).total;

    // The traveller starts paying at the provider before the deadline, and the deadline passes with the payment still under way.
    const started = await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    expect(started.status).toBe('SUCCESS');
    const providerPaymentId = (started.result as { paymentId: string }).paymentId;
    const past = new Date(Date.now() + 2 * HOUR_MS).toISOString();
    expect(await lapse.run(app.executionContext('lapse-refund'), past)).toBe(1);
    expect((await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json()).status).toBe('lapsed');
    // Payments hears of the lapse through the bus, a moment after the sweep: a traveller who asks to pay again is refused once it has.
    let refused = false;
    for (let attempt = 0; attempt < 100 && !refused; attempt++) {
      refused = (await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status === 'ERROR';
      if (!refused) await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(refused).toBe(true);

    // The provider then says the payment succeeded: it came in after the lapse.
    const late = await deliver({
      id: 'evt_late_success',
      type: 'payment.succeeded',
      created: now(),
      data: { id: providerPaymentId, reference: bookingId, amount: total, fee: 300 },
    });
    expect(late.status).toBe('SUCCESS');

    // The refund is asked for in full, with the booking as its reference. The first ask is refused, so the next run asks again.
    for (let attempt = 0; attempt < 100 && !refundAsks.some(ask => ask.accepted); attempt++) {
      await refunds.run(app.executionContext('refund-test'));
      if (!refundAsks.some(ask => ask.accepted)) await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(refundAsks).toHaveLength(2);
    expect(refundAsks[0].accepted).toBe(false);
    expect(refundAsks[1].accepted).toBe(true);
    expect(refundAsks[1].body).toEqual({ payment: providerPaymentId, amount: total, reference: bookingId });
    expect(refundAsks[0].key).not.toBe(refundAsks[1].key);

    // The provider's refund fails: it is owed again, and asked for under a new key.
    await deliver({
      id: 'evt_refund_failed',
      type: 'refund.failed',
      created: now(),
      data: { id: 're_1', payment: providerPaymentId, amount: total, reference: bookingId, status: 'failed' },
    });
    expect(await refunds.run(app.executionContext('refund-again'))).toBe(1);
    expect(refundAsks).toHaveLength(3);
    expect(refundAsks[2].key).not.toBe(refundAsks[1].key);

    // The provider's refund succeeds: nothing more is asked, and the booking is still lapsed, with its payment paid.
    await deliver({
      id: 'evt_refund_done',
      type: 'refund.succeeded',
      created: now(),
      data: { id: 're_2', payment: providerPaymentId, amount: total, reference: bookingId, status: 'succeeded' },
    });
    expect(await refunds.run(app.executionContext('refund-done'))).toBe(0);
    expect(refundAsks).toHaveLength(3);

    const after = await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json();
    expect(after.status).toBe('lapsed');
    expect(after.payment).toEqual(expect.objectContaining({ status: 'paid', amount: total, fee: 300 }));
  });
});
