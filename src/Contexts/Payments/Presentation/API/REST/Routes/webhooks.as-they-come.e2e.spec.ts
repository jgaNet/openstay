import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * The provider's webhooks as they come (feature 29, ADR 32, ADR 33): late, twice, or out of order, a payment still moves once and only
 * forward; a webhook about a payment OpenStay does not know is answered and changes nothing. The provider is a local server that opens
 * payments as the real one would. Each webhook is answered 202 and applied as an operation, so each is awaited before it is read.
 */
const SECRET = 'whsec_asthey';
let app: FastifyApplication;
let api: string;
let provider: Server;
const byKey = new Map<string, unknown>();
let opened = 0;

beforeAll(async () => {
  provider = createServer((request, response) => {
    let data = '';
    request.on('data', chunk => (data += chunk));
    request.on('end', () => {
      const key = request.headers['idempotency-key'] as string | undefined;
      const json = { 'content-type': 'application/json' };
      if (key && byKey.has(key)) {
        response.writeHead(201, json).end(JSON.stringify(byKey.get(key)));
        return;
      }
      const { amount, reference } = JSON.parse(data);
      opened += 1;
      const payment = {
        id: `pay_aht_${opened}`,
        amount,
        reference,
        status: 'requires_payment',
        payUrl: `https://provider.test/pay/pay_aht_${opened}`,
      };
      if (key) byKey.set(key, payment);
      response.writeHead(201, json).end(JSON.stringify(payment));
    });
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
  const { port } = provider.address() as AddressInfo;

  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'openstay-asthey-')), 'openstay.sqlite');
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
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

const LOFT = {
  title: 'Quay flat',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 18000,
  cleaningFee: 0,
  cancellationPolicy: 'moderate',
};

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
  const done = await command('POST', '/accounts', { email, password: 'correct horse', roles });
  expect(done.status).toBe('SUCCESS');
  const { token } = await (await call('POST', '/accounts/login', { email, password: 'correct horse' })).json();
  return token;
}

async function listing(token: string): Promise<string> {
  const done = await command('POST', '/listings', LOFT, token);
  expect(done.status).toBe('SUCCESS');
  const id = done.result as string;
  expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

async function bookedStay(token: string, listingId: string, daysAhead: number): Promise<string> {
  const quoted = await command(
    'POST',
    '/quotes',
    { listingId, checkIn: dayFromToday(daysAhead), checkOut: dayFromToday(daysAhead + 2), guests: 2 },
    token,
  );
  expect(quoted.status).toBe('SUCCESS');
  const done = await command('POST', '/bookings', { quoteId: quoted.result }, token);
  expect(done.status).toBe('SUCCESS');
  return done.result as string;
}

const readBooking = async (id: string, token: string) =>
  (await call('GET', `/bookings/${id}`, undefined, token)).json();

/** Sends a signed webhook and waits for the operation that applies it, so the next read sees its effect. */
async function deliver(event: object, { secret = SECRET } = {}) {
  const body = JSON.stringify(event);
  const t = now();
  const signature = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  const response = await fetch(`${api}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` },
    body,
  });
  expect(response.status).toBe(202);
  return outcome((await response.json()).operationId);
}

describe('the provider’s webhooks, as they come', () => {
  let host: string;
  let traveller: string;
  let booking: string;
  let total: number;
  let paymentId: string;

  beforeAll(async () => {
    host = await accountWith('ines.asthey@example.org', ['host']);
    traveller = await accountWith('tomas.asthey@example.org', ['traveller']);
    booking = await bookedStay(traveller, await listing(host), 50);
    total = (await readBooking(booking, traveller)).total;
    const started = await command('POST', `/bookings/${booking}/pay`, undefined, traveller);
    expect(started.status).toBe('SUCCESS');
    paymentId = (started.result as { paymentId: string }).paymentId;
  });

  it('moves the payment forward, and a late requires_action after the success changes nothing', async () => {
    const succeeded = await deliver({
      id: 'evt_asthey_succeeded',
      type: 'payment.succeeded',
      created: now(),
      data: { id: paymentId, amount: total, reference: booking, status: 'succeeded', fee: 300 },
    });
    expect(succeeded.status).toBe('SUCCESS');
    expect((await readBooking(booking, traveller)).payment).toEqual({
      status: 'paid',
      verified: true,
      disputed: false,
      amount: total,
      fee: 300,
      refunded: 0,
      dueBy: expect.any(String),
    });

    const late = await deliver({
      id: 'evt_asthey_late_action',
      type: 'payment.requires_action',
      created: now() - 60,
      data: {
        id: paymentId,
        amount: total,
        reference: booking,
        status: 'requires_action',
        actionUrl: `https://bank.test/act/${paymentId}`,
      },
    });
    expect(late.status).toBe('SUCCESS');
    expect((await readBooking(booking, traveller)).payment).toEqual({
      status: 'paid',
      verified: true,
      disputed: false,
      amount: total,
      fee: 300,
      refunded: 0,
      dueBy: expect.any(String),
    });
  });

  it('keeps a success final when a failure for the same payment arrives after it', async () => {
    const late = await deliver({
      id: 'evt_asthey_late_failed',
      type: 'payment.failed',
      created: now() - 120,
      data: { id: paymentId, amount: total, reference: booking, status: 'failed', reason: 'declined' },
    });
    expect(late.status).toBe('SUCCESS');
    expect((await readBooking(booking, traveller)).payment).toEqual({
      status: 'paid',
      verified: true,
      disputed: false,
      amount: total,
      fee: 300,
      refunded: 0,
      dueBy: expect.any(String),
    });
    expect((await readBooking(booking, traveller)).status).toBe('confirmed');
  });

  it('answers a replayed webhook as handled, and changes nothing', async () => {
    const replay = await deliver({
      id: 'evt_asthey_succeeded',
      type: 'payment.succeeded',
      created: now(),
      data: { id: paymentId, amount: total, reference: booking, status: 'succeeded', fee: 999 },
    });
    expect(replay.status).toBe('SUCCESS');
    expect((await readBooking(booking, traveller)).payment).toEqual({
      status: 'paid',
      verified: true,
      disputed: false,
      amount: total,
      fee: 300,
      refunded: 0,
      dueBy: expect.any(String),
    });
  });

  it('answers a valid webhook about a payment OpenStay does not know, and changes nothing', async () => {
    const foreign = await deliver({
      id: 'evt_other_platform',
      type: 'payment.succeeded',
      created: now(),
      data: { id: 'pay_other_platform', amount: 4200, reference: 'bk_other_platform', status: 'succeeded', fee: 80 },
    });
    expect(foreign.status).toBe('SUCCESS');

    const unknownPayment = await deliver({
      id: 'evt_unknown_provider_payment',
      type: 'payment.failed',
      created: now(),
      data: { id: 'pay_not_ours', amount: total, reference: booking, status: 'failed', reason: 'declined' },
    });
    expect(unknownPayment.status).toBe('SUCCESS');

    expect((await readBooking(booking, traveller)).payment).toEqual({
      status: 'paid',
      verified: true,
      disputed: false,
      amount: total,
      fee: 300,
      refunded: 0,
      dueBy: expect.any(String),
    });
  });

  it('answers a webhook whose type OpenStay does not keep, and changes nothing', async () => {
    const other = await deliver({
      id: 'evt_charge_refunded',
      type: 'charge.refunded',
      created: now(),
      data: { id: paymentId, amount: total, reference: booking },
    });
    expect(other.status).toBe('SUCCESS');
    expect((await readBooking(booking, traveller)).payment).toEqual({
      status: 'paid',
      verified: true,
      disputed: false,
      amount: total,
      fee: 300,
      refunded: 0,
      dueBy: expect.any(String),
    });
  });
});

describe('a webhook that arrives before the payment it is about is under way', () => {
  it('answers a late failure of a payment still due, and leaves it due', async () => {
    const host = await accountWith('ines.early@example.org', ['host']);
    const traveller = await accountWith('uma.early@example.org', ['traveller']);
    const booking = await bookedStay(traveller, await listing(host), 60);
    const total = (await readBooking(booking, traveller)).total;

    const early = await deliver({
      id: 'evt_early_failed',
      type: 'payment.failed',
      created: now(),
      data: { id: 'pay_aht_early', amount: total, reference: booking, status: 'failed', reason: 'declined' },
    });
    expect(early.status).toBe('SUCCESS');
    expect((await readBooking(booking, traveller)).payment).toEqual({
      status: 'due',
      verified: false,
      disputed: false,
      amount: total,
      fee: 0,
      refunded: 0,
      dueBy: expect.any(String),
    });
  });
});
