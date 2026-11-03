import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * Paying a booking over HTTP (ADR 32): a confirmed booking owes its total, the traveller pays at the provider, and the booking is
 * paid only when the provider's webhook says so. The provider is a local server that opens payments as the real one would.
 */
const SECRET = 'whsec_pay';
let app: FastifyApplication;
let api: string;
let provider: Server;
const opened: { amount: number; reference: string; key: string | undefined }[] = [];
const byKey = new Map<string, unknown>();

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
      opened.push({ amount, reference, key });
      const payment = {
        id: `pay_${opened.length}`,
        amount,
        reference,
        status: 'requires_payment',
        payUrl: `https://provider.test/pay/pay_${opened.length}`,
      };
      if (key) byKey.set(key, payment);
      response.writeHead(201, json).end(JSON.stringify(payment));
    });
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
  const { port } = provider.address() as AddressInfo;

  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'openstay-pay-')), 'openstay.sqlite');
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
  title: 'Harbour flat',
  city: 'Porto',
  capacity: 2,
  nightlyPrice: 24000,
  cleaningFee: 0,
  cancellationPolicy: 'moderate',
};

const DAY_MS = 86_400_000;
const dayFromToday = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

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

/** Reads the booking until its payment shows the status, since the other context applies the confirmation after the commit. */
async function paymentIs(id: string, token: string, status: string | null) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const payment = (await readBooking(id, token)).payment ?? null;
    if ((payment === null ? null : payment.status) === status) return payment;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error(`the payment never became ${status}`);
}

function webhook(event: object, { secret = SECRET } = {}) {
  const body = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return fetch(`${api}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` },
    body,
  });
}

describe('paying a booking', () => {
  let host: string;
  let traveller: string;
  let other: string;
  let booking: string;
  let total: number;

  beforeAll(async () => {
    host = await accountWith('ines.pay@example.org', ['host']);
    traveller = await accountWith('tomas.pay@example.org', ['traveller']);
    other = await accountWith('rita.pay@example.org', ['traveller']);
  });

  it('owes its total from its confirmation, due until paid', async () => {
    const id = await listing(host);
    booking = await bookedStay(traveller, id, 20);

    const payment = await paymentIs(booking, traveller, 'due');
    total = (await readBooking(booking, traveller)).total;
    expect(payment).toEqual({
      status: 'due',
      verified: false,
      disputed: false,
      amount: total,
      fee: 0,
      refunded: 0,
      dueBy: expect.any(String),
    });
    expect((await readBooking(booking, traveller)).status).toBe('confirmed');
  });

  it('is paid at the provider: asking again while it is under way gives the same payment', async () => {
    const first = await command('POST', `/bookings/${booking}/pay`, undefined, traveller);
    expect(first.status).toBe('SUCCESS');
    expect(first.result).toEqual({ paymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });

    const again = await command('POST', `/bookings/${booking}/pay`, undefined, traveller);
    expect(again.result).toEqual(first.result);
    expect(opened).toHaveLength(1);
    expect(opened[0]).toEqual({ amount: total, reference: booking, key: expect.stringMatching(/^payment:.+:1$/) });

    expect(await paymentIs(booking, traveller, 'pending')).toEqual({
      status: 'pending',
      verified: false,
      disputed: false,
      amount: total,
      fee: 0,
      refunded: 0,
      dueBy: expect.any(String),
    });
  });

  it('keeps its dates while its payment is under way', async () => {
    const changed = await command(
      'POST',
      `/bookings/${booking}/change-dates`,
      { checkIn: dayFromToday(22), checkOut: dayFromToday(24) },
      traveller,
    );
    expect(changed.status).toBe('ERROR');
  });

  it('is paid only to its traveller', async () => {
    const done = await command('POST', `/bookings/${booking}/pay`, undefined, other);
    expect(done.status).toBe('ERROR');
    expect(opened).toHaveLength(1);
  });

  it('is due again when the provider says the payment failed, and paid with the fee the provider gave', async () => {
    const failed = await webhook({
      id: 'evt_pay_failed_1',
      type: 'payment.failed',
      created: Math.floor(Date.now() / 1000),
      data: { id: 'pay_1', amount: total, reference: booking, status: 'failed', reason: 'declined' },
    });
    expect(failed.status).toBe(202);
    expect(await paymentIs(booking, traveller, 'due')).toEqual({
      status: 'due',
      verified: false,
      disputed: false,
      amount: total,
      fee: 0,
      refunded: 0,
      dueBy: expect.any(String),
    });

    const second = await command('POST', `/bookings/${booking}/pay`, undefined, traveller);
    expect(second.result).toEqual({ paymentId: 'pay_2', payUrl: 'https://provider.test/pay/pay_2' });

    const succeeded = {
      id: 'evt_pay_succeeded_2',
      type: 'payment.succeeded',
      created: Math.floor(Date.now() / 1000),
      data: { id: 'pay_2', amount: total, reference: booking, status: 'succeeded', fee: 480 },
    };
    expect((await webhook(succeeded)).status).toBe(202);
    expect(await paymentIs(booking, traveller, 'paid')).toEqual({
      status: 'paid',
      verified: true,
      disputed: false,
      amount: total,
      fee: 480,
      refunded: 0,
      dueBy: expect.any(String),
    });

    // The booking's own status does not change, and a replayed webhook changes nothing.
    expect((await webhook(succeeded)).status).toBe(202);
    expect((await readBooking(booking, traveller)).status).toBe('confirmed');
    expect((await readBooking(booking, traveller)).payment).toEqual({
      status: 'paid',
      verified: true,
      disputed: false,
      amount: total,
      fee: 480,
      refunded: 0,
      dueBy: expect.any(String),
    });
  });

  it('is not paid twice, and keeps its dates once paid', async () => {
    expect((await command('POST', `/bookings/${booking}/pay`, undefined, traveller)).status).toBe('ERROR');
    const changed = await command(
      'POST',
      `/bookings/${booking}/change-dates`,
      { checkIn: dayFromToday(22), checkOut: dayFromToday(24) },
      traveller,
    );
    expect(changed.status).toBe('ERROR');
  });

  it('refuses a webhook whose signature does not match, and changes nothing', async () => {
    const body = { id: 'evt_forged', type: 'payment.failed', created: 1, data: { id: 'pay_2', reference: booking } };
    const response = await fetch(`${api}/payments/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'provider-signature': `t=${Math.floor(Date.now() / 1000)},v1=00`,
      },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(400);
    expect((await readBooking(booking, traveller)).payment).toEqual({
      status: 'paid',
      verified: true,
      disputed: false,
      amount: total,
      fee: 480,
      refunded: 0,
      dueBy: expect.any(String),
    });
  });

  it('owes nothing while a request waits for its host, and owes its total once accepted', async () => {
    const id = await listing(host);
    expect((await command('PUT', `/listings/${id}/booking-mode`, { mode: 'request' }, host)).status).toBe('SUCCESS');
    const requested = await bookedStay(traveller, id, 30);
    expect((await readBooking(requested, traveller)).payment).toBeNull();

    expect((await command('POST', `/bookings/${requested}/accept`, undefined, host)).status).toBe('SUCCESS');
    expect(await paymentIs(requested, traveller, 'due')).toEqual({
      status: 'due',
      verified: false,
      disputed: false,
      amount: (await readBooking(requested, traveller)).total,
      fee: 0,
      refunded: 0,
      dueBy: expect.any(String),
    });
  });
});

describe("a payment the provider holds for the traveller's action", () => {
  const ACTION = 'https://bank.test/act';
  let host: string;
  let traveller: string;
  let booking: string;
  let total: number;
  let paymentId: string;

  beforeAll(async () => {
    host = await accountWith('ines.action@example.org', ['host']);
    traveller = await accountWith('uma.action@example.org', ['traveller']);
    booking = await bookedStay(traveller, await listing(host), 40);
    total = (await readBooking(booking, traveller)).total;
  });

  it('reads requires_action with the actionUrl the provider gave, and answers asking to pay with it', async () => {
    const first = await command('POST', `/bookings/${booking}/pay`, undefined, traveller);
    expect(first.status).toBe('SUCCESS');
    paymentId = (first.result as { paymentId: string }).paymentId;

    const waiting = {
      id: 'evt_action_1',
      type: 'payment.requires_action',
      created: Math.floor(Date.now() / 1000),
      data: {
        id: paymentId,
        amount: total,
        reference: booking,
        status: 'requires_action',
        actionUrl: `${ACTION}/${paymentId}`,
      },
    };
    expect((await webhook(waiting)).status).toBe(202);
    expect(await paymentIs(booking, traveller, 'requires_action')).toEqual({
      status: 'requires_action',
      verified: false,
      disputed: false,
      amount: total,
      fee: 0,
      refunded: 0,
      dueBy: expect.any(String),
      actionUrl: `${ACTION}/${paymentId}`,
    });

    // Asking again is the same payment, with its action url, and no second payment is opened.
    const again = await command('POST', `/bookings/${booking}/pay`, undefined, traveller);
    expect(again.result).toEqual({
      paymentId,
      payUrl: `https://provider.test/pay/${paymentId}`,
      actionUrl: `${ACTION}/${paymentId}`,
    });
    expect(opened.filter(o => o.reference === booking)).toHaveLength(1);

    // The same word again changes nothing.
    expect((await webhook(waiting)).status).toBe(202);
    expect((await readBooking(booking, traveller)).payment).toEqual({
      status: 'requires_action',
      verified: false,
      disputed: false,
      amount: total,
      fee: 0,
      refunded: 0,
      dueBy: expect.any(String),
      actionUrl: `${ACTION}/${paymentId}`,
    });
  });

  it('stays so until the provider says it succeeded, and then is paid', async () => {
    expect((await readBooking(booking, traveller)).payment.status).toBe('requires_action');

    const succeeded = {
      id: 'evt_action_succeeded',
      type: 'payment.succeeded',
      created: Math.floor(Date.now() / 1000),
      data: { id: paymentId, amount: total, reference: booking, status: 'succeeded', fee: 600 },
    };
    expect((await webhook(succeeded)).status).toBe(202);
    expect(await paymentIs(booking, traveller, 'paid')).toEqual({
      status: 'paid',
      verified: true,
      disputed: false,
      amount: total,
      fee: 600,
      refunded: 0,
      dueBy: expect.any(String),
    });
  });
});
