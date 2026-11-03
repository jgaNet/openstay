import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * A host refunds part of a paid booking (feature 32, ADR 36): a host, or a manager of the listing's organisation, refunds any amount of at
 * least one cent with a reason of 1 to 200 characters; the refunds of a booking never exceed what was paid, two at once included; each is
 * asked of the provider and reads pending, then refunded. The refunds are listed oldest first, the cancellation's among them, to the
 * traveller, the host, a member of the organisation, and nobody else.
 */
const SECRET = 'whsec_host_refund';
let app: FastifyApplication;
let api: string;
let provider: Server;
let refunds: import('@Contexts/Payments/Application/Sweeps/RequestRefundsSweep').RequestRefundsSweep;
let opened = 0;
const refundAsks: { key: string; body: { payment: string; amount: number; reference: string } }[] = [];

beforeAll(async () => {
  provider = createServer((request, response) => {
    let data = '';
    request.on('data', chunk => (data += chunk));
    request.on('end', () => {
      const json = { 'content-type': 'application/json' };
      const key = String(request.headers['idempotency-key'] ?? '');
      const body = JSON.parse(data);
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

  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'openstay-host-refund-')), 'openstay.sqlite');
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

function expectRefused(done: { status: string; error?: { type: string } }, type: string) {
  expect(done.status).toBe('ERROR');
  expect(done.error?.type).toBe(type);
}

/**
 * A listing of the host's, moved into `organisation` when one is given, and a booking of it `daysAhead` days from now, made and confirmed
 * at once by the traveller. Answers the booking and its total.
 */
async function bookedStay(host: string, traveller: string, daysAhead: number, organisation?: string) {
  const created = await command(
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
  const listingId = created.result as string;
  if (organisation !== undefined) {
    expect(
      (await command('POST', `/listings/${listingId}/move-to-organisation`, { organisationId: organisation }, host))
        .status,
    ).toBe('SUCCESS');
  }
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

/** The traveller pays the total, and the provider's payment succeeds: the booking is paid. */
async function paid(bookingId: string, total: number, traveller: string) {
  const started = await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller);
  expect(started.status).toBe('SUCCESS');
  const providerPaymentId = (started.result as { paymentId: string }).paymentId;
  const done = await deliver({
    id: `evt_paid_${providerPaymentId}`,
    type: 'payment.succeeded',
    created: now(),
    data: { id: providerPaymentId, reference: bookingId, amount: total, fee: 300 },
  });
  expect(done.status).toBe('SUCCESS');
  return providerPaymentId;
}

async function listed(bookingId: string, token: string) {
  return call('GET', `/bookings/${bookingId}/refunds`, undefined, token);
}

describe('a host refunds part of a paid booking', () => {
  it('is owed, asked of the provider, pending, then refunded, and read by the traveller and the host', async () => {
    const host = await accountWith('ana.host-refund@example.org', ['host']);
    const traveller = await accountWith('bruno.host-refund@example.org', ['traveller']);
    const { bookingId, total } = await bookedStay(host, traveller, 3);
    const providerPaymentId = await paid(bookingId, total, traveller);

    const refunded = await command(
      'POST',
      `/bookings/${bookingId}/refunds`,
      { amount: 5000, reason: 'Broken shower' },
      host,
    );
    expect(refunded.status).toBe('SUCCESS');
    const refundId = refunded.result.id as string;

    const owed = await (await listed(bookingId, traveller)).json();
    expect(owed).toHaveLength(1);
    expect(owed[0]).toEqual({
      id: refundId,
      amount: 5000,
      reason: 'Broken shower',
      by: expect.any(String),
      status: 'owed',
      at: expect.any(String),
    });
    expect((await (await listed(bookingId, host)).json())[0].id).toBe(refundId);

    expect(await refunds.run(app.executionContext('host-refund-asked'))).toBe(1);
    expect(refundAsks[refundAsks.length - 1].body).toEqual({
      payment: providerPaymentId,
      amount: 5000,
      reference: bookingId,
    });
    expect((await (await listed(bookingId, traveller)).json())[0].status).toBe('pending');

    await deliver({
      id: `evt_host_refund_${refundId}`,
      type: 'refund.succeeded',
      created: now(),
      data: {
        id: `re_${refundAsks.length}`,
        payment: providerPaymentId,
        amount: 5000,
        reference: bookingId,
        status: 'succeeded',
      },
    });
    expect((await (await listed(bookingId, traveller)).json())[0].status).toBe('refunded');
    const shown = await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json();
    expect(shown.payment.refunded).toBe(5000);
  });

  it('never gives back more than was paid, and of two made at the same moment only what still fits is owed', async () => {
    const host = await accountWith('ana.cap-refund@example.org', ['host']);
    const traveller = await accountWith('bruno.cap-refund@example.org', ['traveller']);
    const { bookingId, total } = await bookedStay(host, traveller, 3);
    await paid(bookingId, total, traveller);

    expectRefused(
      await command('POST', `/bookings/${bookingId}/refunds`, { amount: total + 1, reason: 'Too much' }, host),
      'RefundExceedsPaid',
    );

    const [first, second] = await Promise.all([
      command('POST', `/bookings/${bookingId}/refunds`, { amount: total, reason: 'Storm, first' }, host),
      command('POST', `/bookings/${bookingId}/refunds`, { amount: total, reason: 'Storm, second' }, host),
    ]);
    expect([first.status, second.status].sort()).toEqual(['ERROR', 'SUCCESS']);
    const statuses = [first, second].map(done => done.status === 'SUCCESS');
    expect(statuses.filter(Boolean)).toHaveLength(1);

    const list = await (await listed(bookingId, host)).json();
    expect(list.reduce((sum: number, refund: { amount: number }) => sum + refund.amount, 0)).toBe(total);
    expectRefused(
      await command('POST', `/bookings/${bookingId}/refunds`, { amount: 1, reason: 'Nothing left' }, host),
      'RefundExceedsPaid',
    );
  });

  it("is made by the host or a manager of the listing's organisation, and refused to anyone else", async () => {
    const owner = await accountWith('ana.org-refund@example.org', ['host']);
    const manager = await accountWith('ines.org-refund@example.org', ['host']);
    const viewer = await accountWith('vitor.org-refund@example.org', ['traveller']);
    const traveller = await accountWith('bruno.org-refund@example.org', ['traveller']);
    const stranger = await accountWith('sara.org-refund@example.org', ['traveller']);
    const organisation = (await command('POST', '/organisations', { name: 'Refund Stays' }, owner)).result.id as string;
    const members = `/organisations/${organisation}/members`;
    await command('POST', members, { email: 'ines.org-refund@example.org', role: 'manager' }, owner);
    await command('POST', members, { email: 'vitor.org-refund@example.org', role: 'viewer' }, owner);
    const { bookingId, total } = await bookedStay(owner, traveller, 3, organisation);
    await paid(bookingId, total, traveller);

    expectRefused(
      await command('POST', `/bookings/${bookingId}/refunds`, { amount: 100, reason: 'A traveller' }, traveller),
      'NotAllowed',
    );
    expectRefused(
      await command('POST', `/bookings/${bookingId}/refunds`, { amount: 100, reason: 'A viewer' }, viewer),
      'NotAllowed',
    );
    expectRefused(
      await command('POST', `/bookings/${bookingId}/refunds`, { amount: 100, reason: 'A stranger' }, stranger),
      'NotFound',
    );

    const byManager = await command(
      'POST',
      `/bookings/${bookingId}/refunds`,
      { amount: 100, reason: 'Manager' },
      manager,
    );
    expect(byManager.status).toBe('SUCCESS');
    const byOwner = await command('POST', `/bookings/${bookingId}/refunds`, { amount: 200, reason: 'Owner' }, owner);
    expect(byOwner.status).toBe('SUCCESS');

    const read = await (await listed(bookingId, viewer)).json();
    expect(read.map((refund: { reason: string }) => refund.reason)).toEqual(['Manager', 'Owner']);
    expect(read[0].by).not.toBe(read[1].by);
    expect((await listed(bookingId, stranger)).status).toBe(404);
    expect((await listed(bookingId, '')).status).toBe(401);
  });

  it('is refused for a booking not paid, and for a value the domain does not allow', async () => {
    const host = await accountWith('ana.values-refund@example.org', ['host']);
    const traveller = await accountWith('bruno.values-refund@example.org', ['traveller']);
    const unpaid = await bookedStay(host, traveller, 3);
    expectRefused(
      await command('POST', `/bookings/${unpaid.bookingId}/refunds`, { amount: 100, reason: 'Not paid' }, host),
      'RefundNotPaid',
    );

    const { bookingId, total } = await bookedStay(host, traveller, 3);
    await paid(bookingId, total, traveller);
    expectRefused(
      await command('POST', `/bookings/${bookingId}/refunds`, { amount: 0, reason: 'Nothing' }, host),
      'InvalidRefund',
    );
    expectRefused(
      await command('POST', `/bookings/${bookingId}/refunds`, { amount: 100, reason: '' }, host),
      'InvalidRefund',
    );
    expectRefused(
      await command('POST', `/bookings/${bookingId}/refunds`, { amount: 100, reason: 'x'.repeat(201) }, host),
      'InvalidRefund',
    );
    expect((await (await listed(bookingId, host)).json()).length).toBe(0);
  });

  it("lists a cancelled booking's refund first, owed by nobody, then the host's refund after it", async () => {
    const host = await accountWith('ana.order-refund@example.org', ['host']);
    const traveller = await accountWith('bruno.order-refund@example.org', ['traveller']);
    const { bookingId, total } = await bookedStay(host, traveller, 3);
    await paid(bookingId, total, traveller);

    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe('SUCCESS');
    const cancellation = await (await listed(bookingId, traveller)).json();
    expect(cancellation).toHaveLength(1);
    expect(cancellation[0]).toMatchObject({
      amount: expect.any(Number),
      by: null,
      status: 'owed',
      reason: 'Booking cancelled',
    });

    expect(
      (await command('POST', `/bookings/${bookingId}/refunds`, { amount: 1, reason: 'A kind word' }, host)).status,
    ).toBe('SUCCESS');
    const both = await (await listed(bookingId, host)).json();
    expect(both.map((refund: { reason: string }) => refund.reason)).toEqual(['Booking cancelled', 'A kind word']);
    expect(both[1].by).toEqual(expect.any(String));
  });
});
