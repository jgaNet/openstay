import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A traveller's bank disputes a payment (ADR 43): the booking's payment reads `disputed` while the dispute is open, and the host's
 * payout is held. A dispute opened while the payout is owed is not asked of the provider until the dispute is won; a dispute lost
 * takes the disputed amount out of the host's statement, and the host is paid nothing more for the booking. The application runs
 * against a fake of the provider, which answers the payments and the payouts it is asked for.
 */
const PROVIDER_KEY = 'sk_test_disputes';
const WEBHOOK_SECRET = 'whsec_test_disputes';

let provider: Server;
let providerUrl: string;
let counter: number;
let enabledAccounts: Set<string>;
let last: { account: string; payment: string; payout: string };
let payoutCalls: number;

beforeAll(async () => {
  counter = 0;
  enabledAccounts = new Set();
  payoutCalls = 0;
  last = { account: '', payment: '', payout: '' };
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const send = (status: number, body: unknown) =>
        response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) return send(401, { error: 'key' });

      const body = JSON.parse(raw) as { amount: number; reference: string; account?: string };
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
        payoutCalls += 1;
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
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as {
    total: number;
    payment: { disputed: boolean; dispute?: { outcome: string } };
  };
const readPayouts = async (token: string) =>
  ((await (await request('GET', '/hosts/me/payouts', undefined, token)).json()) as { items: { status: string }[] })
    .items;
type Line = { at: string; type: string; bookingId: string; amount: number };
type Statement = { lines: Line[]; balance: number };
const readStatement = async (from: string, to: string, token: string) =>
  (await (await request('GET', `/hosts/me/statement?from=${from}&to=${to}`, undefined, token)).json()) as Statement;

const FEE = 1000;
const PAID = '2032-03-10T10:00:00.000Z';
const CLOSED = '2032-03-20T10:00:00.000Z';
const FROM = '2032-03-01';
const TO = '2032-04-01';

/** A host with an enabled payout account, and a traveller who has paid a stay that began today. */
async function paidStay(label: string, enableAtProvider: boolean) {
  const host = await account(`host-${label}@example.com`, ['host']);
  const traveller = await account(`traveller-${label}@example.com`, ['traveller']);
  const listingId = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A house by the river',
        city: 'Coimbra',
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
  if (enableAtProvider) enabledAccounts.add(providerAccount);

  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
  const quoteId = (
    await command('POST', '/quotes', { listingId, checkIn: today, checkOut: tomorrow, guests: 2 }, traveller)
  ).result!.id as string;
  const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
  const { total } = await readBooking(bookingId, traveller);
  expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');
  const payment = last.payment;
  expect(
    await webhook({
      id: `evt_dispute_pay_${label}`,
      type: 'payment.succeeded',
      created: epoch(PAID),
      data: { id: payment, amount: total, fee: FEE, reference: bookingId },
    }),
  ).toBe(200);
  await confirmArrival(bookingId, traveller);
  // The account is enabled in Akoste, so the sweep opens the payout; the provider decides whether it is made.
  expect(
    await webhook({
      id: `evt_dispute_account_${label}`,
      type: 'account.updated',
      created: 1,
      data: { id: providerAccount, status: 'enabled' },
    }),
  ).toBe(200);
  return { host, traveller, bookingId, payment, total, providerAccount };
}

describe('A traveller disputes a payment and the host is paid as the dispute closes (ADR 43)', () => {
  it('holds a payout that is owed while the dispute is open, and makes it once the dispute is won', async () => {
    const { host, traveller, bookingId, payment, total, providerAccount } = await paidStay('held', false);
    // The payout is owed, and the sweep asks the provider for it on each run; the provider refuses while the account is not enabled.
    await waitFor(
      () => Promise.resolve(payoutCalls),
      calls => calls >= 1,
    );

    expect(
      await webhook({
        id: 'evt_dispute_created_held',
        type: 'dispute.created',
        created: epoch(PAID),
        data: { id: 'dp_held', payment, amount: total },
      }),
    ).toBe(200);
    const disputed = await waitFor(
      () => readBooking(bookingId, traveller),
      b => b.payment.disputed === true,
    );
    expect(disputed.payment).toMatchObject({ disputed: true, status: 'paid', amount: total, fee: FEE, verified: true });
    expect(disputed.payment.dispute).toBeUndefined();

    // The provider would take the payout now, but the dispute holds it: the sweep asks nothing while the dispute is open.
    enabledAccounts.add(providerAccount);
    await sleep(1500);
    const callsWhileOpen = payoutCalls;
    await sleep(2500);
    expect(payoutCalls).toBe(callsWhileOpen);
    expect(await readPayouts(host)).toEqual([]);

    expect(
      await webhook({
        id: 'evt_dispute_closed_held',
        type: 'dispute.closed',
        created: epoch(CLOSED),
        data: { id: 'dp_held', payment, amount: total, outcome: 'won' },
      }),
    ).toBe(200);
    await waitFor(
      () => readPayouts(host),
      listed => listed.length === 1 && listed[0]?.status === 'pending',
    );
    const closed = await readBooking(bookingId, traveller);
    expect(closed.payment.disputed).toBe(false);
    expect(closed.payment.dispute).toEqual({ outcome: 'won' });
  });

  it('takes the disputed amount out of the statement when lost, and pays the host nothing more', async () => {
    const { host, traveller, bookingId, payment, total } = await paidStay('lost', true);
    await waitFor(
      () => readPayouts(host),
      listed => listed.length === 1 && listed[0]?.status === 'pending',
    );
    const payoutsBefore = await readPayouts(host);

    expect(
      await webhook({
        id: 'evt_dispute_created_lost',
        type: 'dispute.created',
        created: epoch(PAID),
        data: { id: 'dp_lost', payment, amount: total },
      }),
    ).toBe(200);
    await waitFor(
      () => readBooking(bookingId, traveller),
      b => b.payment.disputed === true,
    );
    // A payout already made is not changed by the dispute.
    expect(await readPayouts(host)).toEqual(payoutsBefore);

    expect(
      await webhook({
        id: 'evt_dispute_closed_lost',
        type: 'dispute.closed',
        created: epoch(CLOSED),
        data: { id: 'dp_lost', payment, amount: total, outcome: 'lost' },
      }),
    ).toBe(200);
    const closed = await readBooking(bookingId, traveller);
    expect(closed.payment.disputed).toBe(false);
    expect(closed.payment.dispute).toEqual({ outcome: 'lost' });

    const statement = await readStatement(FROM, TO, host);
    expect(statement.lines.filter(line => line.type === 'dispute')).toEqual([
      { at: CLOSED, type: 'dispute', bookingId, amount: -total },
    ]);
    // The charge, less the provider's fee, less the disputed amount.
    expect(statement.balance).toBe(-FEE);
    expect(await readPayouts(host)).toEqual(payoutsBefore);
  });
});
