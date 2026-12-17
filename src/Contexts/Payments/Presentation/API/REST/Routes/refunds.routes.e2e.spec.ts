import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A booking that lapses before its payment is made, and whose payment then succeeds at the provider, is refunded in full (ADR 34):
 * Akoste asks the provider for the refund with the booking as the reference, asks again while the provider refuses, and the
 * provider's refund webhooks settle it. The booking stays lapsed. The application runs with a payment time of two seconds and a
 * sweep every second, against a fake of the provider.
 */
const PROVIDER_KEY = 'sk_test_refunds';
const WEBHOOK_SECRET = 'whsec_test_refunds';

let provider: Server;
let providerUrl: string;
let providerPayments: number;
let refundCalls: { payment: string; amount: number; reference: string; idempotencyKey?: string }[];
let refundsToRefuse: number;
let refundsMade: number;

beforeAll(async () => {
  providerPayments = 0;
  refundCalls = [];
  refundsToRefuse = 1;
  refundsMade = 0;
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
        const idempotencyKey = request.headers['idempotency-key'] as string | undefined;
        refundCalls.push({
          payment: body.payment as string,
          amount: body.amount,
          reference: body.reference,
          idempotencyKey,
        });
        if (refundsToRefuse > 0) {
          refundsToRefuse -= 1;
          response.writeHead(500, { 'content-type': 'application/json' }).end('{"error":"later"}');
          return;
        }
        refundsMade += 1;
        response.writeHead(201, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            id: `re_${refundsMade}`,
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

type Booking = { status: string; total: number; payment: { status: string; amount: number; fee: number } | null };
const readBooking = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;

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

describe('A booking paid after it lapsed is refunded in full', () => {
  it('asks the provider for the whole payment, again while it refuses, and the webhooks settle it; the booking stays lapsed', async () => {
    const host = await account('host-refund-1@example.com', ['host']);
    const traveller = await account('traveller-refund-1@example.com', ['traveller']);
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
        host,
      )
    ).result!.id as string;
    await command('POST', `/listings/${id}/publish`, undefined, host);

    // A payment started before the deadline holds the lapse until it succeeds or fails (ADR 34): this one starts once the deadline
    // has passed, before the sweep lapses the booking. When the sweep came first, the booking lapsed unpaid, and the traveller books
    // the same nights again.
    let bookingId = '';
    let booked = { total: 0 } as Awaited<ReturnType<typeof readBooking>>;
    let paying: Awaited<ReturnType<typeof command>> | undefined;
    for (let attempt = 0; attempt < 5 && paying?.status !== 'SUCCESS'; attempt++) {
      const quoteId = (
        await command(
          'POST',
          '/quotes',
          { listingId: id, checkIn: '2027-08-02', checkOut: '2027-08-05', guests: 2 },
          traveller,
        )
      ).result!.id as string;
      bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
      booked = await readBooking(bookingId, traveller);
      expect(booked.payment).toMatchObject({ status: 'due' });
      const dueBy = new Date((booked.payment as unknown as { dueBy: string }).dueBy).getTime();
      await new Promise(resolve => setTimeout(resolve, Math.max(0, dueBy - Date.now()) + 20));

      paying = await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller);
      if (paying.status !== 'SUCCESS') {
        await waitFor(
          () => readBooking(bookingId, traveller),
          booking => booking.status === 'lapsed',
        );
      }
    }
    expect(paying?.status).toBe('SUCCESS');
    const paymentId = paying!.result!.paymentId as string;
    expect(paymentId).toMatch(/^pay_/);

    const lapsed = await waitFor(
      () => readBooking(bookingId, traveller),
      booking => booking.status === 'lapsed',
    );
    expect(lapsed.payment).toMatchObject({ status: 'pending' });

    expect(
      await webhook({
        id: 'evt_refund_pay_1_succeeded',
        type: 'payment.succeeded',
        created: 1,
        data: { id: paymentId, amount: booked.total, reference: bookingId, status: 'succeeded', fee: 360 },
      }),
    ).toBe(200);

    // The first refund is refused by the provider, so it is asked again, under the same key, and the second is taken.
    await waitFor(
      async () => refundCalls.length,
      count => count >= 2,
    );
    expect(refundCalls[0]).toEqual({
      payment: paymentId,
      amount: booked.total,
      reference: bookingId,
      idempotencyKey: expect.any(String),
    });
    expect(refundCalls[1]).toEqual(refundCalls[0]);

    // The provider failed the refund that was made: it is owed again, and asked under a key of its own.
    expect(
      await webhook({
        id: 'evt_refund_re_1_failed',
        type: 'refund.failed',
        created: 2,
        data: { id: 're_1', payment: paymentId, amount: booked.total, reference: bookingId, status: 'failed' },
      }),
    ).toBe(200);
    await waitFor(
      async () => refundCalls.length,
      count => count >= 3,
    );
    expect(refundCalls[2].idempotencyKey).not.toBe(refundCalls[1].idempotencyKey);

    expect(
      await webhook({
        id: 'evt_refund_re_2_succeeded',
        type: 'refund.succeeded',
        created: 3,
        data: { id: 're_2', payment: paymentId, amount: booked.total, reference: bookingId, status: 'succeeded' },
      }),
    ).toBe(200);

    const settledCount = refundCalls.length;
    await new Promise(resolve => setTimeout(resolve, 1500));
    expect(refundCalls.length).toBe(settledCount);

    const after = await readBooking(bookingId, traveller);
    expect(after.status).toBe('lapsed');
    expect(after.payment).toMatchObject({ status: 'paid', amount: booked.total, fee: 360 });
  }, 40000);
});

type CancelledBooking = {
  status: string;
  total: number;
  cancellation?: { refundable: number };
  refund?: { amount: number; status: string };
  payment: { status: string; amount: number; fee: number; refunded: number } | null;
};
const readCancelled = async (bookingId: string, token: string): Promise<CancelledBooking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as CancelledBooking;

describe('A paid booking that is cancelled is refunded what its cancellation owes back (ADR 35)', () => {
  it('asks the provider for the refundable amount, with the booking as the reference, and reads refunded only once the provider says so', async () => {
    const host = await account('host-refund-2@example.com', ['host']);
    const traveller = await account('traveller-refund-2@example.com', ['traveller']);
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
        host,
      )
    ).result!.id as string;
    await command('POST', `/listings/${id}/publish`, undefined, host);

    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId: id, checkIn: '2027-09-02', checkOut: '2027-09-05', guests: 2 },
        traveller,
      )
    ).result!.id as string;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
    const booked = await readCancelled(bookingId, traveller);

    const paying = await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    const providerPayment = (paying.result as { paymentId: string }).paymentId;
    expect(
      await webhook({
        id: `evt_cancel_${providerPayment}_succeeded`,
        type: 'payment.succeeded',
        created: 1,
        data: { id: providerPayment, amount: booked.total, reference: bookingId, status: 'succeeded', fee: 360 },
      }),
    ).toBe(200);
    await waitFor(
      () => readCancelled(bookingId, traveller),
      booking => booking.payment?.status === 'paid',
    );

    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe('SUCCESS');
    const cancelled = await readCancelled(bookingId, traveller);
    const refundable = cancelled.cancellation!.refundable;
    expect(cancelled).toMatchObject({ status: 'cancelled' });
    expect(refundable).toBeGreaterThan(0);

    // The provider is asked for the refundable amount, with the booking as the reference, and the booking reads pending once it accepts.
    const asked = await waitFor(
      async () => refundCalls.filter(call => call.reference === bookingId),
      calls => calls.length >= 1,
    );
    expect(asked[0]).toEqual({
      payment: providerPayment,
      amount: refundable,
      reference: bookingId,
      idempotencyKey: expect.any(String),
    });
    await waitFor(
      () => readCancelled(bookingId, traveller),
      booking => booking.refund?.status === 'pending',
    );

    expect(
      await webhook({
        id: `evt_cancel_${providerPayment}_refund`,
        type: 'refund.succeeded',
        created: 2,
        data: {
          id: 're_cancel',
          payment: providerPayment,
          amount: refundable,
          reference: bookingId,
          status: 'succeeded',
        },
      }),
    ).toBe(200);
    const refunded = await waitFor(
      () => readCancelled(bookingId, traveller),
      booking => booking.refund?.status === 'refunded',
    );
    expect(refunded).toMatchObject({
      status: 'cancelled',
      refund: { amount: refundable, status: 'refunded' },
      payment: { status: 'paid', refunded: refundable },
    });

    // Asked once, and never again once the provider says it was made.
    const settledCount = refundCalls.filter(call => call.reference === bookingId).length;
    await new Promise(resolve => setTimeout(resolve, 1500));
    expect(refundCalls.filter(call => call.reference === bookingId).length).toBe(settledCount);
  }, 40000);
});
