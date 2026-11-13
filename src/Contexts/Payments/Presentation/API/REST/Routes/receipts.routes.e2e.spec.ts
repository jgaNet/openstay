import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A traveller's receipts over HTTP (feature 46), against a fake of the provider as the payments suite uses one: each payment that
 * succeeds gets the next number from 1, once, however many times the provider says so; a traveller lists their own receipts, the most
 * recent first; a caller with no account lists none.
 */
const PROVIDER_KEY = 'sk_test_receipts';
const WEBHOOK_SECRET = 'whsec_test_receipts';

let provider: Server;
let providerUrl: string;
let paymentsByKey: Map<string, Record<string, unknown>>;
let providerRefunds: number;

beforeAll(async () => {
  paymentsByKey = new Map();
  providerRefunds = 0;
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
        // A refund is asked for the payment it refunds, and is pending until the provider says it succeeded.
        providerRefunds += 1;
        response.writeHead(201, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            id: `re_${providerRefunds}`,
            payment: body.payment,
            amount: body.amount,
            reference: body.reference,
            status: 'pending',
          }),
        );
        return;
      }
      const { amount, reference } = body;
      const key = (request.headers['idempotency-key'] as string | undefined) ?? reference;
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

const listingBody = {
  title: 'A place',
  city: 'Porto',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2000,
  cancellationPolicy: 'flexible',
};

async function listing(token: string): Promise<string> {
  const id = (await command('POST', '/listings', listingBody, token)).result!.id as string;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function bookStay(traveller: string, id: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId: id, checkIn, checkOut, guests: 2 }, traveller)).result!
    .id as string;
  const booked = await command('POST', '/bookings', { quoteId }, traveller);
  expect(booked.status).toBe('SUCCESS');
  return booked.result!.id as string;
}

type Booking = { status: string; total: number; payment: { status: string; amount: number } | null };

/** Reads a booking until its payment is due: the payment follows the booking's confirmation through the outbox. */
async function dueTotal(bookingId: string, token: string): Promise<number> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const booking = (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;
    if (booking.payment !== null) return booking.total;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The payment never fell due');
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

type Receipt = { number: number; kind: string; bookingId: string; amount: number; at: string };

const receiptsOf = async (token: string): Promise<Receipt[]> =>
  (await (await request('GET', '/receipts/mine', undefined, token)).json()) as Receipt[];

/** Pays a booking at the provider and says it succeeded, as the provider's webhook; returns the payment's provider id. */
async function paidAtProvider(bookingId: string, traveller: string, total: number, eventId: string): Promise<string> {
  const paid = await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller);
  expect(paid.status).toBe('SUCCESS');
  const paymentId = paid.result!.paymentId as string;
  expect(
    await webhook({
      id: eventId,
      type: 'payment.succeeded',
      created: 1,
      data: { id: paymentId, amount: total, reference: bookingId, status: 'succeeded', fee: 360 },
    }),
  ).toBe(200);
  return paymentId;
}

/** Reads the receipts until there are `count` of them: the success is numbered in the transaction that records it, so this is short. */
async function receiptsUntil(token: string, count: number): Promise<Receipt[]> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const receipts = await receiptsOf(token);
    if (receipts.length >= count) return receipts;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error(`The receipts never reached ${count}`);
}

describe('Receipts of the payments that succeed', () => {
  it('numbers the payment that succeeds from 1, and lists it to the traveller who paid, and to no one else', async () => {
    const host = await account('host-receipts-1@example.com', ['host']);
    const traveller = await account('traveller-receipts-1@example.com', ['traveller']);
    const someoneElse = await account('someone-receipts-1@example.com', ['traveller']);
    const id = await listing(host);
    const bookingId = await bookStay(traveller, id, '2027-03-02', '2027-03-05');
    const total = await dueTotal(bookingId, traveller);

    await paidAtProvider(bookingId, traveller, total, 'evt_receipts_1_succeeded');

    expect(await receiptsUntil(traveller, 1)).toEqual([
      {
        number: 1,
        kind: 'payment',
        bookingId,
        amount: total,
        currency: 'EUR',
        cardFee: 0,
        at: '1970-01-01T00:00:01.000Z',
      },
    ]);
    expect(await receiptsOf(someoneElse)).toEqual([]);
  });

  it('numbers the next success from 2, and lists the most recent first', async () => {
    const host = await account('host-receipts-2@example.com', ['host']);
    const traveller = await account('traveller-receipts-2@example.com', ['traveller']);
    const id = await listing(host);
    const bookingId = await bookStay(traveller, id, '2027-04-02', '2027-04-04');
    const total = await dueTotal(bookingId, traveller);

    await paidAtProvider(bookingId, traveller, total, 'evt_receipts_2_succeeded');

    const receipts = await receiptsUntil(traveller, 1);
    expect(receipts.map(receipt => receipt.number)).toEqual([2]);
    expect(receipts[0]).toMatchObject({ kind: 'payment', bookingId, amount: total });
  });

  it('numbers a success once, however many times the provider says it succeeded', async () => {
    const host = await account('host-receipts-3@example.com', ['host']);
    const traveller = await account('traveller-receipts-3@example.com', ['traveller']);
    const id = await listing(host);
    const bookingId = await bookStay(traveller, id, '2027-05-02', '2027-05-04');
    const total = await dueTotal(bookingId, traveller);

    const paymentId = await paidAtProvider(bookingId, traveller, total, 'evt_receipts_3_succeeded');
    expect(
      await webhook({
        id: 'evt_receipts_3_succeeded_again',
        type: 'payment.succeeded',
        created: 1,
        data: { id: paymentId, amount: total, reference: bookingId, status: 'succeeded', fee: 360 },
      }),
    ).toBe(200);

    const receipts = await receiptsUntil(traveller, 1);
    expect(receipts.map(receipt => receipt.number)).toEqual([3]);
    expect(await receiptsOf(traveller)).toHaveLength(1);
  });

  it('numbers a refund that succeeds next, for its positive amount, beside the payment it refunds', async () => {
    const host = await account('host-receipts-4@example.com', ['host']);
    const traveller = await account('traveller-receipts-4@example.com', ['traveller']);
    const id = await listing(host);
    const bookingId = await bookStay(traveller, id, '2027-06-02', '2027-06-04');
    const total = await dueTotal(bookingId, traveller);
    const paymentId = await paidAtProvider(bookingId, traveller, total, 'evt_receipts_4_succeeded');
    const paymentReceipt = (await receiptsUntil(traveller, 1))[0];

    // The host refunds a part; the refund is asked of the provider, and is pending until the provider says it was made.
    expect(
      (await command('POST', `/bookings/${bookingId}/refunds`, { amount: 2500, reason: 'The storm' }, host)).status,
    ).toBe('SUCCESS');
    for (let attempt = 0; attempt < 400; attempt++) {
      const refunds = (await (await request('GET', `/bookings/${bookingId}/refunds`, undefined, traveller)).json()) as {
        status: string;
      }[];
      if (refunds[0]?.status === 'pending') break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }

    expect(
      await webhook({
        id: 'evt_receipts_4_refund',
        type: 'refund.succeeded',
        created: 2,
        data: { id: 're_1', payment: paymentId, amount: 2500, reference: bookingId, status: 'succeeded' },
      }),
    ).toBe(200);

    const [refund, payment] = await receiptsUntil(traveller, 2);
    expect(payment).toEqual(paymentReceipt);
    expect(refund).toEqual({
      number: paymentReceipt.number + 1,
      kind: 'refund',
      bookingId,
      amount: 2500,
      currency: 'EUR',
      cardFee: 0,
      at: '1970-01-01T00:00:02.000Z',
    });
  });

  it('refuses the list to a caller with no account', async () => {
    expect((await request('GET', '/receipts/mine')).status).toBe(401);
  });
});
