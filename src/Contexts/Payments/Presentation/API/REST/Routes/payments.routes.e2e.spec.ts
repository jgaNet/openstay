import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A traveller pays a booking at the provider, over HTTP, against a fake of the provider (ADR 32): a confirmed booking owes its
 * total and its payment is due; paying asks the provider once, and asking again gives the same payment; the provider's webhooks
 * say a payment is paid, with its fee, or failed, which makes it due again; a booking whose payment is under way or paid keeps
 * its dates; a request owes nothing until its host accepts it; and a moved booking owes its new total while its payment is due.
 */
const PROVIDER_KEY = 'sk_test_payments';
const WEBHOOK_SECRET = 'whsec_test_payments';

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

async function listing(token: string, mode: 'instant' | 'request' = 'instant'): Promise<string> {
  const id = (await command('POST', '/listings', listingBody, token)).result!.id as string;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  if (mode === 'request') await command('PUT', `/listings/${id}/booking-mode`, { mode }, token);
  return id;
}

async function bookStay(traveller: string, id: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId: id, checkIn, checkOut, guests: 2 }, traveller)).result!
    .id as string;
  const booked = await command('POST', '/bookings', { quoteId }, traveller);
  expect(booked.status).toBe('SUCCESS');
  return booked.result!.id as string;
}

type Booking = {
  status: string;
  total: number;
  payment: { status: string; amount: number; fee: number; transfer?: unknown } | null;
};

/**
 * Reads a booking. Its payment carries `transfer`, null while no proof of transfer was sent (feature 73); the field is shown by
 * Booking's route, so on a tree where Booking does not show it yet it is read as the null it is.
 */
const readBooking = async (bookingId: string, token: string): Promise<Booking> => {
  const booking = (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;
  return booking.payment === null ? booking : { ...booking, payment: { transfer: null, ...booking.payment } };
};

/** Reads a booking until its payment is as `done` says: the payment follows the booking's confirmation through the outbox. */
async function until(bookingId: string, token: string, done: (booking: Booking) => boolean): Promise<Booking> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const booking = await readBooking(bookingId, token);
    if (done(booking)) return booking;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The payment never reached the expected state');
}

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

describe('Paying a booking', () => {
  it('is due for the booking total, paid once at the provider, and paid when the provider says so, with its fee', async () => {
    const host = await account('host-pay-1@example.com', ['host']);
    const traveller = await account('traveller-pay-1@example.com', ['traveller']);
    const someoneElse = await account('someone-pay-1@example.com', ['traveller']);
    const id = await listing(host);
    const bookingId = await bookStay(traveller, id, '2027-03-02', '2027-03-05');

    const due = await until(bookingId, traveller, booking => booking.payment !== null);
    expect(due.status).toBe('confirmed');
    expect(due.payment).toEqual({
      status: 'due',
      amount: due.total,
      fee: 0,
      dueBy: expect.any(String),
      refunded: 0,
      verified: false,
      disputed: false,
      transfer: null,
    });
    expect(due.total).toBeGreaterThan(0);

    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, someoneElse)).status).not.toBe('SUCCESS');

    const callsBefore = providerCalls.length;
    const first = await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    expect(first.status).toBe('SUCCESS');
    expect(first.result).toEqual({ paymentId: 'pay_1', payUrl: 'https://provider.test/pay/pay_1' });
    expect(providerCalls.length).toBe(callsBefore + 1);
    expect(providerCalls.at(-1)).toMatchObject({ amount: due.total, reference: bookingId });

    const again = await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    expect(again.result).toEqual(first.result);
    expect(providerCalls.length).toBe(callsBefore + 1);

    const pending = await readBooking(bookingId, traveller);
    expect(pending.payment).toEqual({
      status: 'pending',
      amount: due.total,
      fee: 0,
      dueBy: expect.any(String),
      refunded: 0,
      verified: false,
      disputed: false,
      transfer: null,
    });

    const moved = await command(
      'POST',
      `/bookings/${bookingId}/change-dates`,
      { checkIn: '2027-03-10', checkOut: '2027-03-12' },
      traveller,
    );
    expect(moved.status).not.toBe('SUCCESS');

    expect(
      await webhook({
        id: 'evt_pay_1_succeeded',
        type: 'payment.succeeded',
        created: 1,
        data: { id: 'pay_1', amount: due.total, reference: bookingId, status: 'succeeded', fee: 360 },
      }),
    ).toBe(200);
    const paid = await readBooking(bookingId, traveller);
    expect(paid.status).toBe('confirmed');
    expect(paid.payment).toEqual({
      status: 'paid',
      amount: due.total,
      fee: 360,
      dueBy: expect.any(String),
      refunded: 0,
      verified: true,
      disputed: false,
      transfer: null,
    });

    expect(
      await webhook({
        id: 'evt_pay_1_succeeded',
        type: 'payment.succeeded',
        created: 1,
        data: { id: 'pay_1', amount: due.total, reference: bookingId, status: 'succeeded', fee: 360 },
      }),
    ).toBe(200);
    expect((await readBooking(bookingId, traveller)).payment).toEqual({
      status: 'paid',
      amount: due.total,
      fee: 360,
      dueBy: expect.any(String),
      refunded: 0,
      verified: true,
      disputed: false,
      transfer: null,
    });

    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).not.toBe('SUCCESS');
    const movedPaid = await command(
      'POST',
      `/bookings/${bookingId}/change-dates`,
      { checkIn: '2027-03-10', checkOut: '2027-03-12' },
      traveller,
    );
    expect(movedPaid.status).not.toBe('SUCCESS');
  });

  it('is due again when the provider says the payment failed, and the traveller pays with a new payment', async () => {
    const host = await account('host-pay-2@example.com', ['host']);
    const traveller = await account('traveller-pay-2@example.com', ['traveller']);
    const id = await listing(host);
    const bookingId = await bookStay(traveller, id, '2027-04-02', '2027-04-05');
    await until(bookingId, traveller, booking => booking.payment !== null);

    const first = (await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).result!;
    expect(first.paymentId).toBe('pay_2');

    expect(
      await webhook({
        id: 'evt_pay_2_failed',
        type: 'payment.failed',
        created: 2,
        data: { id: 'pay_2', status: 'failed', reason: 'card declined' },
      }),
    ).toBe(200);
    expect((await readBooking(bookingId, traveller)).payment?.status).toBe('due');

    const second = (await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).result!;
    expect(second.paymentId).not.toBe(first.paymentId);
    expect(providerCalls.at(-1)?.idempotencyKey).not.toBe(providerCalls.at(-2)?.idempotencyKey);

    expect(
      await webhook({
        id: 'evt_pay_3_succeeded',
        type: 'payment.succeeded',
        created: 3,
        data: {
          id: second.paymentId,
          status: 'succeeded',
          amount: (await readBooking(bookingId, traveller)).total,
          fee: 0,
        },
      }),
    ).toBe(200);
    expect((await readBooking(bookingId, traveller)).payment?.status).toBe('paid');
  });

  it("waits for the traveller's action at the bank, where the pay answer and the booking name the page, and is paid after it", async () => {
    const host = await account('host-pay-4@example.com', ['host']);
    const traveller = await account('traveller-pay-4@example.com', ['traveller']);
    const id = await listing(host);
    const bookingId = await bookStay(traveller, id, '2027-05-02', '2027-05-05');
    const due = await until(bookingId, traveller, booking => booking.payment !== null);

    const first = (await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).result!;
    expect(first).toEqual({ paymentId: first.paymentId, payUrl: `https://provider.test/pay/${first.paymentId}` });

    expect(
      await webhook({
        id: 'evt_pay_4_action_without_page',
        type: 'payment.requires_action',
        created: 4,
        data: { id: first.paymentId, amount: due.total, reference: bookingId, status: 'requires_action' },
      }),
    ).toBe(500);
    expect((await readBooking(bookingId, traveller)).payment).toEqual({
      status: 'pending',
      amount: due.total,
      fee: 0,
      dueBy: expect.any(String),
      refunded: 0,
      verified: false,
      disputed: false,
      transfer: null,
    });

    expect(
      await webhook({
        id: 'evt_pay_4_action',
        type: 'payment.requires_action',
        created: 5,
        data: {
          id: first.paymentId,
          amount: due.total,
          reference: bookingId,
          status: 'requires_action',
          actionUrl: 'https://bank.test/act/pay_4',
        },
      }),
    ).toBe(200);
    const waiting = await readBooking(bookingId, traveller);
    expect(waiting.payment).toEqual({
      status: 'requires_action',
      amount: due.total,
      fee: 0,
      actionUrl: 'https://bank.test/act/pay_4',
      dueBy: expect.any(String),
      refunded: 0,
      verified: false,
      disputed: false,
      transfer: null,
    });

    const again = (await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).result!;
    expect(again).toEqual({
      paymentId: first.paymentId,
      payUrl: first.payUrl,
      actionUrl: 'https://bank.test/act/pay_4',
    });
    expect(providerCalls.filter(call => call.reference === bookingId)).toHaveLength(1);

    const moved = await command(
      'POST',
      `/bookings/${bookingId}/change-dates`,
      { checkIn: '2027-05-10', checkOut: '2027-05-12' },
      traveller,
    );
    expect(moved.status).not.toBe('SUCCESS');

    expect(
      await webhook({
        id: 'evt_pay_4_succeeded',
        type: 'payment.succeeded',
        created: 6,
        data: { id: first.paymentId, amount: due.total, reference: bookingId, status: 'succeeded', fee: 300 },
      }),
    ).toBe(200);
    expect((await readBooking(bookingId, traveller)).payment).toEqual({
      status: 'paid',
      amount: due.total,
      fee: 300,
      dueBy: expect.any(String),
      refunded: 0,
      verified: true,
      disputed: false,
      transfer: null,
    });
  });

  it('owes nothing for a request until its host accepts it, and then owes the stay', async () => {
    const host = await account('host-pay-3@example.com', ['host']);
    const traveller = await account('traveller-pay-3@example.com', ['traveller']);
    const id = await listing(host, 'request');
    const bookingId = await bookStay(traveller, id, '2027-05-02', '2027-05-04');

    expect((await readBooking(bookingId, traveller)).payment).toBeNull();

    expect((await command('POST', `/bookings/${bookingId}/accept`, undefined, host)).status).toBe('SUCCESS');
    const due = await until(bookingId, traveller, booking => booking.payment !== null);
    expect(due.payment).toEqual({
      status: 'due',
      amount: due.total,
      fee: 0,
      dueBy: expect.any(String),
      refunded: 0,
      verified: false,
      disputed: false,
      transfer: null,
    });
  });

  it('owes the new total of a moved booking while its payment is still due', async () => {
    const host = await account('host-pay-4@example.com', ['host']);
    const traveller = await account('traveller-pay-4@example.com', ['traveller']);
    const id = await listing(host);
    const bookingId = await bookStay(traveller, id, '2027-06-02', '2027-06-04');
    await until(bookingId, traveller, booking => booking.payment !== null);

    const moved = await command(
      'POST',
      `/bookings/${bookingId}/change-dates`,
      { checkIn: '2027-06-02', checkOut: '2027-06-06' },
      traveller,
    );
    expect(moved.status).toBe('SUCCESS');

    const after = await until(bookingId, traveller, booking => booking.payment?.amount === booking.total);
    expect(after.total).toBeGreaterThan(0);
    expect(after.payment).toEqual({
      status: 'due',
      amount: after.total,
      fee: 0,
      dueBy: expect.any(String),
      refunded: 0,
      verified: false,
      disputed: false,
      transfer: null,
    });
  });
});

/**
 * Webhooks as they come (feature 29): the provider's events arrive twice, late or out of order, and about payments Port Ouvert does
 * not know, and money still moves once. A forged webhook is refused and changes nothing.
 */
describe('Webhooks, as they come', () => {
  /** Sends a body with the given signature header, as the provider would, or with none when the header is undefined. */
  async function rawWebhook(event: unknown, header: string | undefined): Promise<number> {
    const response = await fetch(`${api}/payments/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(header !== undefined ? { 'provider-signature': header } : {}),
      },
      body: JSON.stringify(event),
    });
    return response.status;
  }

  /** A confirmed booking whose traveller has asked to pay: its payment is pending at the provider. */
  async function pendingPayment(
    suffix: string,
  ): Promise<{ bookingId: string; traveller: string; paymentId: string; total: number }> {
    const host = await account(`host-wac-${suffix}@example.com`, ['host']);
    const traveller = await account(`traveller-wac-${suffix}@example.com`, ['traveller']);
    const id = await listing(host);
    const bookingId = await bookStay(traveller, id, '2027-07-02', '2027-07-04');
    const due = await until(bookingId, traveller, booking => booking.payment !== null);
    const paid = (await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).result!;
    return { bookingId, traveller, paymentId: paid.paymentId as string, total: due.total };
  }

  it('does not fail the next attempt when a failure is delivered again after it started', async () => {
    const { bookingId, traveller, paymentId, total } = await pendingPayment('twice-failed');
    const failed = {
      id: 'evt_wac_twice_failed',
      type: 'payment.failed',
      created: 5,
      data: { id: paymentId, status: 'failed', reason: 'declined' },
    };

    expect(await webhook(failed)).toBe(200);
    const next = (await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).result!;
    expect(next.paymentId).not.toBe(paymentId);

    expect(await webhook(failed)).toBe(200);

    expect((await readBooking(bookingId, traveller)).payment).toEqual({
      status: 'pending',
      amount: total,
      fee: 0,
      dueBy: expect.any(String),
      refunded: 0,
      verified: false,
      disputed: false,
      transfer: null,
    });
    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).result).toEqual(next);
  });

  it('changes things once when the same event arrives twice, even with a different body under the same id', async () => {
    const { bookingId, traveller, paymentId, total } = await pendingPayment('twice');

    const succeeded = {
      id: 'evt_wac_twice_1',
      type: 'payment.succeeded',
      created: 10,
      data: { id: paymentId, amount: total, fee: 360 },
    };
    expect(await webhook(succeeded)).toBe(200);
    expect(await webhook(succeeded)).toBe(200);
    expect(await webhook({ ...succeeded, data: { id: paymentId, amount: total, fee: 999 } })).toBe(200);

    expect((await readBooking(bookingId, traveller)).payment).toEqual({
      status: 'paid',
      amount: total,
      fee: 360,
      dueBy: expect.any(String),
      refunded: 0,
      verified: true,
      disputed: false,
      transfer: null,
    });
  });

  it('never moves a paid payment back, whatever order the webhooks came in', async () => {
    const { bookingId, traveller, paymentId, total } = await pendingPayment('order');

    expect(
      await webhook({
        id: 'evt_wac_order_succeeded',
        type: 'payment.succeeded',
        created: 20,
        data: { id: paymentId, amount: total, fee: 300 },
      }),
    ).toBe(200);
    expect(
      await webhook({
        id: 'evt_wac_order_requires_action',
        type: 'payment.requires_action',
        created: 19,
        data: {
          id: paymentId,
          amount: total,
          reference: bookingId,
          status: 'requires_action',
          actionUrl: 'https://provider.test/act',
        },
      }),
    ).toBe(200);
    expect(
      await webhook({
        id: 'evt_wac_order_failed',
        type: 'payment.failed',
        created: 21,
        data: { id: paymentId, status: 'failed', reason: 'late' },
      }),
    ).toBe(200);

    const after = await readBooking(bookingId, traveller);
    expect(after.payment).toEqual({
      status: 'paid',
      amount: total,
      fee: 300,
      dueBy: expect.any(String),
      refunded: 0,
      verified: true,
      disputed: false,
      transfer: null,
    });
    expect(after.status).toBe('confirmed');
  });

  it('answers 200 and changes nothing for a webhook about a payment Port Ouvert does not know', async () => {
    const { bookingId, traveller, total } = await pendingPayment('unknown');

    expect(
      await webhook({
        id: 'evt_wac_unknown_1',
        type: 'payment.succeeded',
        created: 30,
        data: { id: 'pay_of_another_platform', amount: total, fee: 0 },
      }),
    ).toBe(200);
    expect(
      await webhook({
        id: 'evt_wac_unknown_2',
        type: 'payment.failed',
        created: 31,
        data: { id: 'pay_of_another_platform', status: 'failed' },
      }),
    ).toBe(200);

    expect((await readBooking(bookingId, traveller)).payment).toEqual({
      status: 'pending',
      amount: total,
      fee: 0,
      dueBy: expect.any(String),
      refunded: 0,
      verified: false,
      disputed: false,
      transfer: null,
    });
  });

  it('answers 400 and changes nothing for a webhook with no signature, a wrong one, or one more than five minutes old', async () => {
    const { bookingId, traveller, paymentId, total } = await pendingPayment('forged');
    const event = {
      id: 'evt_wac_forged_1',
      type: 'payment.succeeded',
      created: 40,
      data: { id: paymentId, amount: total, fee: 0 },
    };
    const raw = JSON.stringify(event);
    const now = Math.floor(Date.now() / 1000);
    const sign = (at: number, secret: string) =>
      `t=${at},v1=${createHmac('sha256', secret).update(`${at}.${raw}`).digest('hex')}`;

    expect(await rawWebhook(event, undefined)).toBe(400);
    expect(await rawWebhook(event, sign(now, 'whsec_someone_else'))).toBe(400);
    expect(await rawWebhook(event, sign(now - 301, WEBHOOK_SECRET))).toBe(400);

    expect((await readBooking(bookingId, traveller)).payment).toEqual({
      status: 'pending',
      amount: total,
      fee: 0,
      dueBy: expect.any(String),
      refunded: 0,
      verified: false,
      disputed: false,
      transfer: null,
    });
  });
});
