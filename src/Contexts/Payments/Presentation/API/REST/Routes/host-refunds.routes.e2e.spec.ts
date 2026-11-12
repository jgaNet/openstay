import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host refunds part of a paid booking (ADR 36): the host or a manager of the listing may, the refunds are never more than was
 * paid, each one is asked of the provider with the booking as the reference, and the traveller, the host and the others who read
 * the booking read them, oldest first. The application runs against a fake of the provider, which takes every refund it is asked.
 */
const PROVIDER_KEY = 'sk_test_host_refunds';
const WEBHOOK_SECRET = 'whsec_test_host_refunds';

let provider: Server;
let providerUrl: string;
let providerPayments: number;
let providerRefunds: number;
let refundCalls: { payment: string; amount: number; reference: string }[];

beforeAll(async () => {
  providerPayments = 0;
  providerRefunds = 0;
  refundCalls = [];
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) {
        response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"key"}');
        return;
      }
      const body = JSON.parse(raw) as { amount: number; reference: string; payment?: string };
      if (request.url === '/refunds') {
        refundCalls.push({ payment: body.payment as string, amount: body.amount, reference: body.reference });
        providerRefunds += 1;
        const id = `re_${providerRefunds}`;
        response.writeHead(201, { 'content-type': 'application/json' }).end(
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

      providerPayments += 1;
      const id = `pay_${providerPayments}`;
      response.writeHead(201, { 'content-type': 'application/json' }).end(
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
  providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>(resolve => provider.close(() => resolve()));
});

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
    paymentWebhookSecret: WEBHOOK_SECRET,
    jobsIntervalSeconds: 1,
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: Record<string, unknown> };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

/** A webhook as the provider sends it: its body as sent, and the signature the provider would put on it. */
async function webhook(event: unknown): Promise<number> {
  const raw = JSON.stringify(event);
  const at = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', WEBHOOK_SECRET).update(`${at}.${raw}`).digest('hex');
  const response = await fetch(`${api}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${at},v1=${v1}` },
    body: raw,
  });
  return response.status;
}

type Booking = { status: string; total: number; payment: { status: string; refunded: number } | null };
const readBooking = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;

type Refund = { id: string; amount: number; reason: string | null; by: string | null; status: string; at: string };
const readRefunds = async (bookingId: string, token: string): Promise<Refund[]> =>
  (await (await request('GET', `/bookings/${bookingId}/refunds`, undefined, token)).json()) as Refund[];

/** Waits until `done` holds of the condition's reading, or fails once the time runs out. */
async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let attempt = 0; attempt < 400 && !done(value); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 20));
    value = await read();
  }
  if (!done(value)) throw new Error('The condition never held');
  return value;
}

describe('A host refunds part of a paid booking (ADR 36)', () => {
  it('refunds what was paid at most, asks the provider for each refund, and lists them to the parties who read the booking', async () => {
    const host = await account('host-refunds-e2e@example.com', ['host']);
    const traveller = await account('traveller-refunds-e2e@example.com', ['traveller']);
    const stranger = await account('stranger-refunds-e2e@example.com', ['traveller']);

    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A place by the sea',
          city: 'Porto',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 2000,
          cancellationPolicy: 'flexible',
        },
        host,
      )
    ).result!.id as string;
    await command('POST', `/listings/${listingId}/publish`, undefined, host);

    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-09-02', checkOut: '2027-09-05', guests: 2 },
        traveller,
      )
    ).result!.id as string;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
    const booked = await readBooking(bookingId, traveller);
    expect(booked.payment).toMatchObject({ status: 'due' });

    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');
    expect(
      await webhook({
        id: 'evt_host_refunds_pay_1',
        type: 'payment.succeeded',
        created: 1,
        data: { id: 'pay_1', amount: booked.total, reference: bookingId, status: 'succeeded', fee: 360 },
      }),
    ).toBe(200);
    await waitFor(
      () => readBooking(bookingId, traveller),
      paid => paid.payment?.status === 'paid',
    );

    // Only the host, or a manager of the listing's organisation, refunds: not a stranger, and not the traveller.
    const refuses = { amount: 2500, reason: 'Broken shower' };
    expect((await command('POST', `/bookings/${bookingId}/refunds`, refuses, stranger)).status).toBe('ERROR');
    expect((await command('POST', `/bookings/${bookingId}/refunds`, refuses, traveller)).status).toBe('ERROR');

    // The host refunds a part: it is asked of the provider for that amount, with the booking as the reference.
    const first = await command('POST', `/bookings/${bookingId}/refunds`, refuses, host);
    expect(first.status).toBe('SUCCESS');
    expect(first.result).toEqual({ id: expect.any(String) });
    const asked = await waitFor(
      async () => refundCalls.filter(call => call.reference === bookingId),
      calls => calls.length >= 1,
    );
    expect(asked[0]).toEqual({ payment: 'pay_1', amount: 2500, reference: bookingId });

    expect(
      await webhook({
        id: 'evt_host_refunds_re_1',
        type: 'refund.succeeded',
        created: 2,
        data: { id: 're_1', payment: 'pay_1', amount: 2500, reference: bookingId, status: 'succeeded' },
      }),
    ).toBe(200);
    const listed = await waitFor(
      () => readRefunds(bookingId, traveller),
      refunds => refunds.length === 1 && refunds[0]?.status === 'refunded',
    );
    expect(listed).toEqual([
      {
        id: first.result!.id,
        amount: 2500,
        currency: 'EUR',
        reason: 'Broken shower',
        by: expect.any(String),
        status: 'refunded',
        at: expect.any(String),
      },
    ]);
    expect(listed[0]!.by).not.toBeNull();

    // Never more than was paid: the rest is given, and one cent more is refused.
    const rest = booked.total - 2500;
    expect(
      (await command('POST', `/bookings/${bookingId}/refunds`, { amount: rest + 1, reason: 'Too much' }, host)).status,
    ).toBe('ERROR');
    expect(
      (await command('POST', `/bookings/${bookingId}/refunds`, { amount: rest, reason: 'The storm' }, host)).status,
    ).toBe('SUCCESS');

    // Oldest first, and the traveller reads them all.
    const all = await readRefunds(bookingId, traveller);
    expect(all.map(refund => [refund.amount, refund.reason])).toEqual([
      [2500, 'Broken shower'],
      [rest, 'The storm'],
    ]);

    // A stranger may not read the booking's refunds, as the booking is not found to them.
    expect((await request('GET', `/bookings/${bookingId}/refunds`, undefined, stranger)).status).toBe(404);

    // A refund whose reason is missing is refused by the transport.
    expect((await request('POST', `/bookings/${bookingId}/refunds`, { amount: 100 }, host)).status).toBe(400);
  }, 60000);
});
