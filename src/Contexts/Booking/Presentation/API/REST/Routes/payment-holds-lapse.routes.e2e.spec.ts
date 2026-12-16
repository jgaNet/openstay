import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Payments → Booking: a payment under way holds the booking's lapse (ADR 34). A traveller who started paying before the deadline is
 * never refused for the minutes the money takes to arrive: the booking stays confirmed past its deadline while the payment is under
 * way, is paid when the provider says it succeeded, and lapses under its original deadline when the provider says it failed. The
 * application runs with a payment time of two seconds and a sweep every second, against a fake of the provider.
 */
const PROVIDER_KEY = 'sk_test_payment_holds_lapse';
const WEBHOOK_SECRET = 'whsec_test_payment_holds_lapse';

let provider: Server;
let providerUrl: string;
let providerCalls: { idempotencyKey?: string; amount: number; reference: string }[];
let paymentsByKey: Map<string, Record<string, unknown>>;

beforeAll(async () => {
  paymentsByKey = new Map();
  providerCalls = [];
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) {
        response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"key"}');
        return;
      }
      const { amount, reference } = JSON.parse(raw) as { amount: number; reference: string };
      const idempotencyKey = request.headers['idempotency-key'] as string | undefined;
      providerCalls.push({ idempotencyKey, amount, reference });
      const key = idempotencyKey ?? reference;
      if (!paymentsByKey.has(key)) {
        const id = `pay_${paymentsByKey.size + 1}`;
        paymentsByKey.set(key, {
          id,
          amount,
          reference,
          status: 'requires_payment',
          payUrl: `https://provider.test/pay/${id}`,
        });
      }
      response.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify(paymentsByKey.get(key)));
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
    paymentTtlSeconds: 2,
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

type Settled = { status: string; error?: string; result?: Record<string, unknown> };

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

async function listing(token: string): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Porto',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 2000,
        cancellationPolicy: 'flexible',
      },
      token,
    )
  ).result!.id as string;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

type Booking = { id: string; status: string; total: number; payment: { status: string; dueBy?: string } | null };

const readBooking = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;

async function until(bookingId: string, token: string, done: (booking: Booking) => boolean): Promise<Booking> {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const booking = await readBooking(bookingId, token);
    if (done(booking)) return booking;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('The booking never reached the expected state');
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** A webhook as the provider sends it: its body as sent, and the signature the provider would put on it. */
function signed(event: unknown) {
  const raw = JSON.stringify(event);
  const at = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', WEBHOOK_SECRET).update(`${at}.${raw}`).digest('hex');
  return { raw, header: `t=${at},v1=${v1}` };
}

async function webhook(event: unknown): Promise<number> {
  const { raw, header } = signed(event);
  const response = await fetch(`${api}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': header },
    body: raw,
  });
  return response.status;
}

/** A confirmed booking whose traveller started paying at once, before its deadline: its payment is under way at the provider. */
async function payingBooking(suffix: string, checkIn: string, checkOut: string) {
  const host = await account(`host-hold-${suffix}@example.com`, ['host']);
  const traveller = await account(`traveller-hold-${suffix}@example.com`, ['traveller']);
  const id = await listing(host);
  const quoted = await command('POST', '/quotes', { listingId: id, checkIn, checkOut, guests: 2 }, traveller);
  expect(quoted).toMatchObject({ status: 'SUCCESS' });
  const quoteId = quoted.result!.id as string;
  const booked = await command('POST', '/bookings', { quoteId }, traveller);
  const bookingId = booked.result!.id as string;
  const due = await until(bookingId, traveller, booking => booking.payment !== null);
  const paid = await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller);
  expect(paid.status).toBe('SUCCESS');
  return {
    bookingId,
    traveller,
    paymentId: paid.result!.paymentId as string,
    total: due.total,
    dueBy: due.payment!.dueBy!,
  };
}

describe('Payments → Booking (a payment under way holds the lapse)', () => {
  it('keeps the booking past its deadline while its payment is under way, and keeps it once the payment succeeded', async () => {
    const { bookingId, traveller, paymentId, total, dueBy } = await payingBooking(
      'succeeds',
      '2027-01-12',
      '2027-01-14',
    );

    // Past the deadline and two sweeps: the payment started before it holds the lapse.
    await pause(Math.max(0, new Date(dueBy).getTime() - Date.now()) + 2500);
    expect(await readBooking(bookingId, traveller)).toMatchObject({
      id: bookingId,
      status: 'confirmed',
      payment: { status: 'pending' },
    });

    expect(
      await webhook({
        id: 'evt_hold_succeeded',
        type: 'payment.succeeded',
        data: { id: paymentId, amount: total, fee: 300 },
      }),
    ).toBe(200);
    const paid = await until(bookingId, traveller, booking => booking.payment?.status === 'paid');
    expect(paid.status).toBe('confirmed');
    await pause(1500);
    expect((await readBooking(bookingId, traveller)).status).toBe('confirmed');
  });

  it('lapses the booking under its original deadline once its payment failed', async () => {
    const { bookingId, traveller, paymentId, dueBy } = await payingBooking('fails', '2027-01-19', '2027-01-21');

    await pause(Math.max(0, new Date(dueBy).getTime() - Date.now()) + 2500);
    expect((await readBooking(bookingId, traveller)).status).toBe('confirmed');

    expect(
      await webhook({
        id: 'evt_hold_failed',
        type: 'payment.failed',
        data: { id: paymentId, status: 'failed', reason: 'card declined' },
      }),
    ).toBe(200);
    const lapsed = await until(bookingId, traveller, booking => booking.status === 'lapsed');
    expect(lapsed.id).toBe(bookingId);
    const history = (await (await request('GET', `/bookings/${bookingId}/history`, undefined, traveller)).json()) as {
      status: string;
      by: string | null;
      at: string;
    }[];
    expect(history.at(-1)).toEqual({ status: 'lapsed', by: null, at: dueBy });
  });
});
