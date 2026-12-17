import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host reads the statement of the money of their bookings (ADR 39): each charge, the provider's fee for it, each refund and each
 * payout, at the moment the provider said so, the oldest first, with the balance up to the end of the range. The application runs
 * against a fake of the provider, which answers the payments, the payouts and the refunds it is asked for.
 */
const PROVIDER_KEY = 'sk_test_host_statement';
const WEBHOOK_SECRET = 'whsec_test_host_statement';

let provider: Server;
let providerUrl: string;
let counter: number;
let enabledAccounts: Set<string>;
/** The ids the fake gave last, so that a test names the provider's objects it was answered with. */
let last: { account: string; payment: string; payout: string; refund: string };
let payoutCalls: { account: string; amount: number; reference: string; idempotencyKey: string }[];
let refundCalls: { payment: string; amount: number; reference: string }[];

beforeAll(async () => {
  counter = 0;
  enabledAccounts = new Set();
  payoutCalls = [];
  refundCalls = [];
  last = { account: '', payment: '', payout: '', refund: '' };
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const send = (status: number, body: unknown) =>
        response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) return send(401, { error: 'key' });

      const body = JSON.parse(raw) as { amount: number; reference: string; account?: string; payment?: string };
      counter += 1;
      if (request.url === '/accounts') {
        last.account = `acct_${counter}`;
        return send(201, {
          id: last.account,
          status: 'pending',
          onboardingUrl: `https://provider.test/onboard/acct_${counter}`,
        });
      }
      if (request.url === '/payouts') {
        payoutCalls.push({
          account: body.account as string,
          amount: body.amount,
          reference: body.reference,
          idempotencyKey: String(request.headers['idempotency-key']),
        });
        if (!enabledAccounts.has(body.account as string)) return send(400, { error: 'account not enabled' });
        last.payout = `po_${counter}`;
        return send(201, {
          id: last.payout,
          account: body.account,
          amount: body.amount,
          reference: body.reference,
          status: 'pending',
        });
      }
      if (request.url === '/refunds') {
        refundCalls.push({ payment: body.payment as string, amount: body.amount, reference: body.reference });
        last.refund = `re_${counter}`;
        return send(201, {
          id: last.refund,
          payment: body.payment,
          amount: body.amount,
          reference: body.reference,
          status: 'pending',
        });
      }
      last.payment = `pay_${counter}`;
      return send(201, {
        id: last.payment,
        amount: body.amount,
        reference: body.reference,
        status: 'requires_payment',
        payUrl: `https://provider.test/pay/pay_${counter}`,
      });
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

/** The traveller confirms the arrival once Booking has heard the stay is paid: the host's payout is released (ADR 118). */
async function confirmArrival(bookingId: string, traveller: string): Promise<void> {
  const confirmed = await waitFor(
    () => command('POST', `/bookings/${bookingId}/confirm-arrival`, undefined, traveller),
    settled => settled.status === 'SUCCESS',
  );
  expect(confirmed.status).toBe('SUCCESS');
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const epoch = (iso: string) => Date.parse(iso) / 1000;
const readBooking = async (bookingId: string, token: string) =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as { total: number };

type Line = { at: string; type: string; bookingId: string; amount: number };
type Statement = { lines: Line[]; balance: number };
const readStatement = async (from: string, to: string, token: string) => {
  const response = await request('GET', `/hosts/me/statement?from=${from}&to=${to}`, undefined, token);
  return { status: response.status, body: (await response.json()) as Statement | { message: string } };
};
const readPayouts = async (token: string) =>
  ((await (await request('GET', '/hosts/me/payouts', undefined, token)).json()) as { items: { status: string }[] })
    .items;

const MARCH_1 = '2031-03-01';
const APRIL_1 = '2031-04-01';
/** When the provider said each thing happened, as the webhooks carry it. */
const PAID_A = '2031-03-10T10:00:00.000Z';
const PAID_B = '2031-03-11T10:00:00.000Z';
const PAID_OUT_A = '2031-03-12T09:00:00.000Z';
const REFUNDED_B = '2031-03-15T10:00:00.000Z';
const FEE_A = 1000;
const REFUND_B = 2000;

describe('A host reads the statement of the money of their bookings (ADR 39)', () => {
  it('lists each charge, fee, refund and payout the provider confirmed, oldest first, with the balance up to the range end', async () => {
    const host = await account('host-statement-e2e@example.com', ['host']);
    const traveller = await account('traveller-statement-e2e@example.com', ['traveller']);
    const stranger = await account('stranger-statement-e2e@example.com', ['traveller']);

    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A house by the sea',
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
    expect((await command('POST', '/hosts/me/payout-account', undefined, host)).status).toBe('SUCCESS');
    const providerAccount = last.account;

    const book = async (checkIn: string, checkOut: string) => {
      const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, traveller)).result!
        .id as string;
      const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
      const { total } = await readBooking(bookingId, traveller);
      expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');
      return { bookingId, total, payment: last.payment };
    };

    // A stay that has begun today: paid in full, with the provider's fee. Nothing is on the statement before the payment.
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
    const a = await book(today, tomorrow);
    expect(
      await webhook({
        id: 'evt_statement_pay_a',
        type: 'payment.succeeded',
        created: epoch(PAID_A),
        data: { id: a.payment, amount: a.total, fee: FEE_A, reference: a.bookingId },
      }),
    ).toBe(200);
    await confirmArrival(a.bookingId, traveller);

    // The account is enabled, and the host is paid: the payout is pending, and a pending payout is not on the statement.
    enabledAccounts.add(providerAccount);
    expect(
      await webhook({
        id: 'evt_statement_account_1',
        type: 'account.updated',
        created: 1,
        data: { id: providerAccount, status: 'enabled' },
      }),
    ).toBe(200);
    await waitFor(
      () => readPayouts(host),
      listed => listed.length === 1 && listed[0]?.status === 'pending',
    );
    const payoutA = last.payout;
    const beforePayout = await waitFor(
      () => readStatement(MARCH_1, APRIL_1, host),
      s => s.status === 200 && (s.body as Statement).lines.length === 2,
    );
    expect(beforePayout.body).toEqual({
      currency: 'EUR',
      lines: [
        { at: PAID_A, type: 'charge', bookingId: a.bookingId, amount: a.total },
        { at: PAID_A, type: 'fee', bookingId: a.bookingId, amount: -FEE_A },
      ],
      balance: a.total - FEE_A,
    });

    // A second stay, a week out, paid with no fee: its refund is asked of the provider and confirmed.
    const inAWeek = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
    const inAWeekPlus2 = new Date(Date.now() + 9 * 86400_000).toISOString().slice(0, 10);
    const b = await book(inAWeek, inAWeekPlus2);
    expect(
      await webhook({
        id: 'evt_statement_pay_b',
        type: 'payment.succeeded',
        created: epoch(PAID_B),
        data: { id: b.payment, amount: b.total, fee: 0, reference: b.bookingId },
      }),
    ).toBe(200);
    expect(
      (await command('POST', `/bookings/${b.bookingId}/refunds`, { amount: REFUND_B, reason: 'Broken shower' }, host))
        .status,
    ).toBe('SUCCESS');
    await waitFor(
      async () => refundCalls.filter(call => call.reference === b.bookingId),
      calls => calls.length === 1,
    );
    const refundB = last.refund;
    expect(
      await webhook({
        id: 'evt_statement_refund_b',
        type: 'refund.succeeded',
        created: epoch(REFUNDED_B),
        data: { id: refundB, payment: b.payment, amount: REFUND_B, reference: b.bookingId, status: 'succeeded' },
      }),
    ).toBe(200);
    await waitFor(
      () => readStatement(MARCH_1, APRIL_1, host),
      s => s.status === 200 && (s.body as Statement).lines.length === 4,
    );

    // The provider says the payout was paid, at its moment: the payout is a line too, and the balance is what Akoste holds.
    expect(
      await webhook({
        id: 'evt_statement_payout_a',
        type: 'payout.paid',
        created: epoch(PAID_OUT_A),
        data: {
          id: payoutA,
          account: providerAccount,
          amount: a.total - FEE_A,
          reference: a.bookingId,
          status: 'paid',
        },
      }),
    ).toBe(200);
    const whole = await waitFor(
      () => readStatement(MARCH_1, APRIL_1, host),
      s => s.status === 200 && (s.body as Statement).lines.length === 5,
    );
    expect(whole.body).toEqual({
      currency: 'EUR',
      lines: [
        { at: PAID_A, type: 'charge', bookingId: a.bookingId, amount: a.total },
        { at: PAID_A, type: 'fee', bookingId: a.bookingId, amount: -FEE_A },
        { at: PAID_B, type: 'charge', bookingId: b.bookingId, amount: b.total },
        { at: PAID_OUT_A, type: 'payout', bookingId: a.bookingId, amount: -(a.total - FEE_A) },
        { at: REFUNDED_B, type: 'refund', bookingId: b.bookingId, amount: -REFUND_B },
      ],
      balance: b.total - REFUND_B,
    });
    expect(payoutCalls).toHaveLength(1);
    await sleep(50);

    // A range runs from its first day up to, not including, its last: the lines inside it, and the balance up to its end.
    expect((await readStatement('2031-03-11', '2031-03-12', host)).body).toEqual({
      currency: 'EUR',
      lines: [{ at: PAID_B, type: 'charge', bookingId: b.bookingId, amount: b.total }],
      balance: a.total - FEE_A + b.total,
    });
    expect((await readStatement('2031-03-12', '2031-03-13', host)).body).toEqual({
      currency: 'EUR',
      lines: [{ at: PAID_OUT_A, type: 'payout', bookingId: a.bookingId, amount: -(a.total - FEE_A) }],
      balance: b.total,
    });

    // A range that makes no sense is refused with the reason; a missing day is refused by the transport.
    expect((await readStatement('2031-03-12', '2031-03-12', host)).status).toBe(400);
    expect((await readStatement('2031-02-30', '2031-03-12', host)).status).toBe(400);
    expect((await request('GET', `/hosts/me/statement?from=${MARCH_1}`, undefined, host)).status).toBe(400);

    // Only a host reads a statement, and only a signed-in one.
    expect((await readStatement(MARCH_1, APRIL_1, stranger)).status).toBe(403);
    expect((await readStatement(MARCH_1, APRIL_1, traveller)).status).toBe(403);
    expect((await request('GET', `/hosts/me/statement?from=${MARCH_1}&to=${APRIL_1}`)).status).toBe(401);
  });
});

describe('A host reads the statement and the earnings of each currency apart (ADR 88)', () => {
  it('counts the lines of the currency asked, the euro when none is, and refuses a currency that is not one of the four', async () => {
    const host = await account('host-currencies-statement-e2e@example.com', ['host']);
    const traveller = await account('traveller-currencies-statement-e2e@example.com', ['traveller']);

    // A stay that has begun, at a listing in the currency given, paid in full with the provider's fee, as the provider confirmed it at `paidAt`.
    const payStay = async (tag: string, currency: string, paidAt: string) => {
      const listingId = (
        await command(
          'POST',
          '/listings',
          {
            title: `A flat for ${tag}`,
            city: 'Porto',
            capacity: 2,
            nightlyPrice: 10000,
            cleaningFee: 2000,
            cancellationPolicy: 'flexible',
            currency,
          },
          host,
        )
      ).result!.id as string;
      await command('POST', `/listings/${listingId}/publish`, undefined, host);
      const today = new Date().toISOString().slice(0, 10);
      const dayAfterTomorrow = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
      const quoteId = (
        await command(
          'POST',
          '/quotes',
          { listingId, checkIn: today, checkOut: dayAfterTomorrow, guests: 2 },
          traveller,
        )
      ).result!.id as string;
      const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
      const { total } = await readBooking(bookingId, traveller);
      expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');
      expect(
        await webhook({
          id: `evt_currency_pay_${tag}`,
          type: 'payment.succeeded',
          created: epoch(paidAt),
          data: { id: last.payment, amount: total, fee: FEE_A, reference: bookingId },
        }),
      ).toBe(200);
      return { bookingId, total };
    };

    const euro = await payStay('currencies-eur', 'EUR', PAID_A);
    const pounds = await payStay('currencies-gbp', 'GBP', PAID_B);

    const statement = async (query: string) => {
      const response = await request(
        'GET',
        `/hosts/me/statement?from=${MARCH_1}&to=${APRIL_1}${query}`,
        undefined,
        host,
      );
      return {
        status: response.status,
        body: (await response.json()) as { currency: string; lines: Line[]; balance: number },
      };
    };

    // The euro is what is read when no currency is asked, and the lines of sterling are not in it.
    expect(await statement('')).toEqual({
      status: 200,
      body: {
        currency: 'EUR',
        lines: [
          { at: PAID_A, type: 'charge', bookingId: euro.bookingId, amount: euro.total },
          { at: PAID_A, type: 'fee', bookingId: euro.bookingId, amount: -FEE_A },
        ],
        balance: euro.total - FEE_A,
      },
    });
    expect(await statement('&currency=GBP')).toEqual({
      status: 200,
      body: {
        currency: 'GBP',
        lines: [
          { at: PAID_B, type: 'charge', bookingId: pounds.bookingId, amount: pounds.total },
          { at: PAID_B, type: 'fee', bookingId: pounds.bookingId, amount: -FEE_A },
        ],
        balance: pounds.total - FEE_A,
      },
    });
    expect((await statement('&currency=JPY')).status).toBe(200);
    expect((await statement('&currency=usd')).status).toBe(400);
    expect((await statement('&currency=USD')).status).toBe(400);

    const earnings = async (query: string) => {
      const response = await request('GET', `/hosts/me/earnings?year=2031${query}`, undefined, host);
      return { status: response.status, body: await response.json() };
    };
    expect(await earnings('&currency=GBP')).toEqual({
      status: 200,
      body: [{ month: '2031-03', currency: 'GBP', charged: pounds.total, fees: FEE_A, refunded: 0, paidOut: 0 }],
    });
    expect(await earnings('')).toEqual({
      status: 200,
      body: [{ month: '2031-03', currency: 'EUR', charged: euro.total, fees: FEE_A, refunded: 0, paidOut: 0 }],
    });
    expect((await earnings('&currency=XYZ')).status).toBe(400);
  });
});
