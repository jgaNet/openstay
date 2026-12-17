import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host is paid what a stay earned (ADR 37): once the stay has begun, through the provider, to the host's enabled account, with the
 * booking as the reference, once per booking. The application runs against a fake of the provider, which pays only the enabled accounts.
 */
const PROVIDER_KEY = 'sk_test_host_payouts';
const WEBHOOK_SECRET = 'whsec_test_host_payouts';

let provider: Server;
let providerUrl: string;
let counter: number;
let enabledAccounts: Set<string>;
/** The ids the fake gave last, so that a test names the provider's objects it was answered with. */
let last: { account: string; payment: string; payout: string };
let payoutCalls: { account: string; amount: number; reference: string; idempotencyKey: string }[];

beforeAll(async () => {
  counter = 0;
  enabledAccounts = new Set();
  payoutCalls = [];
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
        const idempotencyKey = String(request.headers['idempotency-key']);
        payoutCalls.push({
          account: body.account as string,
          amount: body.amount,
          reference: body.reference,
          idempotencyKey,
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

type Payout = { id: string; bookingIds: string[]; amount: number; status: string; at: string };
const readPayouts = async (token: string): Promise<{ status: number; body: Payout[] | { message: string } }> => {
  const response = await request('GET', '/hosts/me/payouts', undefined, token);
  const body = (await response.json()) as { items: Payout[] } | { message: string };
  return { status: response.status, body: 'items' in body ? body.items : body };
};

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
const readBooking = async (bookingId: string, token: string) =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as {
    total: number;
    payment: { status: string } | null;
  };

describe('A host is paid what the stay earned, once the arrival is settled (ADR 37, ADR 118)', () => {
  it('is paid once the stay has begun and its arrival is confirmed, once the host has an enabled account, less the fee, and lists the payout', async () => {
    const host = await account('host-payouts-e2e@example.com', ['host']);
    const traveller = await account('traveller-payouts-e2e@example.com', ['traveller']);
    const stranger = await account('stranger-payouts-e2e@example.com', ['traveller']);

    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A house in the hills',
          city: 'Lisbon',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 2000,
          cancellationPolicy: 'flexible',
        },
        host,
      )
    ).result!.id as string;
    await command('POST', `/listings/${listingId}/publish`, undefined, host);

    // The host opens an account; the provider has not enabled it yet.
    expect((await command('POST', '/hosts/me/payout-account', undefined, host)).status).toBe('SUCCESS');
    const providerAccount = last.account;

    // A stay that has begun today (UTC), paid in full.
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
    const quoteId = (
      await command('POST', '/quotes', { listingId, checkIn: today, checkOut: tomorrow, guests: 2 }, traveller)
    ).result!.id as string;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
    const { total } = await readBooking(bookingId, traveller);
    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');
    expect((await readBooking(bookingId, traveller)).payment).toMatchObject({ status: 'pending' });

    // The provider says the payment succeeded, with its fee: the host is owed the rest, and nothing is asked yet.
    const fee = 1000;
    expect(
      await webhook({
        id: 'evt_payment_succeeded_1',
        type: 'payment.succeeded',
        created: 1,
        data: { id: last.payment, amount: total, fee, reference: bookingId },
      }),
    ).toBe(200);

    // The account is not enabled: nothing is paid, and the host lists nothing.
    await sleep(1500);
    expect(await readPayouts(host)).toEqual({ status: 200, body: [] });
    expect(payoutCalls).toHaveLength(0);

    // The provider enables the account: the sweep asks once, and the payout is pending.
    enabledAccounts.add(providerAccount);
    expect(
      await webhook({
        id: 'evt_account_enabled_1',
        type: 'account.updated',
        created: 2,
        data: { id: providerAccount, status: 'enabled' },
      }),
    ).toBe(200);

    // The arrival is not settled yet: a card payment's payout waits for it (ADR 118), and nothing is asked.
    await sleep(1500);
    expect(await readPayouts(host)).toEqual({ status: 200, body: [] });
    expect(payoutCalls).toHaveLength(0);

    // The traveller confirms the arrival: the payout is released, the sweep asks once, and the payout is pending.
    await confirmArrival(bookingId, traveller);
    const pending = await waitFor(
      () => readPayouts(host),
      listed => Array.isArray(listed.body) && listed.body.length === 1,
    );
    expect(pending.body).toEqual([
      expect.objectContaining({ bookingIds: [bookingId], amount: total - fee, status: 'pending' }),
    ]);
    expect(payoutCalls).toEqual([
      { account: providerAccount, amount: total - fee, reference: bookingId, idempotencyKey: `payout:${bookingId}:1` },
    ]);

    // Still once, however many sweeps run; and the provider says it was paid.
    await sleep(1500);
    expect(payoutCalls).toHaveLength(1);
    expect(
      await webhook({
        id: 'evt_payout_paid_1',
        type: 'payout.paid',
        created: 3,
        data: { id: last.payout, account: providerAccount, amount: total - fee, reference: bookingId, status: 'paid' },
      }),
    ).toBe(200);
    const paid = await waitFor(
      () => readPayouts(host),
      listed => Array.isArray(listed.body) && listed.body[0]?.status === 'paid',
    );
    expect(paid.body).toEqual([expect.objectContaining({ status: 'paid', amount: total - fee })]);

    // Only a host lists payouts.
    expect((await readPayouts(stranger)).status).toBe(403);
  });
});

let eventSeq = 0;
const accountUpdated = (tag: string, providerAccount: string, status: 'enabled' | 'disabled') => {
  eventSeq += 1;
  return webhook({
    id: `evt_account_${tag}_${eventSeq}`,
    type: 'account.updated',
    created: 100 + eventSeq,
    data: { id: providerAccount, status },
  });
};
const payoutEvent = (
  type: 'payout.paid' | 'payout.failed',
  providerPayoutId: string,
  providerAccount: string,
  amount: number,
  bookingId: string,
) => {
  eventSeq += 1;
  return webhook({
    id: `evt_${type}_${eventSeq}`,
    type,
    created: 100 + eventSeq,
    data: {
      id: providerPayoutId,
      account: providerAccount,
      amount,
      reference: bookingId,
      status: type === 'payout.paid' ? 'paid' : 'failed',
    },
  });
};

/**
 * A stay that has begun today (UTC), paid in full, whose host has opened an account the provider has not enabled yet. What the host
 * is owed is the total less the provider's fee: `net`.
 */
async function paidStay(
  tag: string,
): Promise<{ host: string; bookingId: string; providerAccount: string; net: number }> {
  const host = await account(`host-${tag}-e2e@example.com`, ['host']);
  const traveller = await account(`traveller-${tag}-e2e@example.com`, ['traveller']);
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
      },
      host,
    )
  ).result!.id as string;
  await command('POST', `/listings/${listingId}/publish`, undefined, host);
  expect((await command('POST', '/hosts/me/payout-account', undefined, host)).status).toBe('SUCCESS');
  const providerAccount = last.account;

  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
  const quoteId = (
    await command('POST', '/quotes', { listingId, checkIn: today, checkOut: tomorrow, guests: 2 }, traveller)
  ).result!.id as string;
  const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
  const { total } = await readBooking(bookingId, traveller);
  expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');

  const fee = 1000;
  expect(
    await webhook({
      id: `evt_payment_succeeded_${tag}`,
      type: 'payment.succeeded',
      created: 1,
      data: { id: last.payment, amount: total, fee, reference: bookingId },
    }),
  ).toBe(200);
  await confirmArrival(bookingId, traveller);
  return { host, bookingId, providerAccount, net: total - fee };
}

const asked = (bookingId: string) =>
  payoutCalls.filter(call => call.reference === bookingId).map(call => call.idempotencyKey);

describe('A failed payout gives way to a new one (ADR 38)', () => {
  it('reads failed, is owed again under its next key, and is never paid twice', async () => {
    const { host, bookingId, providerAccount, net } = await paidStay('failed-first');
    enabledAccounts.add(providerAccount);
    expect(await accountUpdated('failed-first', providerAccount, 'enabled')).toBe(200);

    const first = await waitFor(
      () => readPayouts(host),
      listed => Array.isArray(listed.body) && listed.body.length === 1,
    );
    const firstId = (first.body as Payout[])[0].id;
    const firstProvider = last.payout;
    expect(asked(bookingId)).toEqual([`payout:${bookingId}:1`]);

    // The provider says it failed: it reads failed, and the next run opens and asks a new payout for the same booking.
    expect(await payoutEvent('payout.failed', firstProvider, providerAccount, net, bookingId)).toBe(200);
    const replaced = await waitFor(
      () => readPayouts(host),
      listed => Array.isArray(listed.body) && listed.body.length === 2 && listed.body.some(p => p.status === 'pending'),
    );
    // The most recent first: the replacement, then the payout it gives way to.
    expect(replaced.body).toEqual([
      expect.objectContaining({ bookingIds: [bookingId], amount: net, status: 'pending' }),
      expect.objectContaining({ id: firstId, bookingIds: [bookingId], amount: net, status: 'failed' }),
    ]);
    const second = (replaced.body as Payout[]).find(p => p.status === 'pending')!;
    expect(second.id).not.toBe(firstId);
    const secondProvider = last.payout;
    expect(asked(bookingId)).toEqual([`payout:${bookingId}:1`, `payout:${bookingId}:2`]);

    // A late word that the failed payout was paid changes nothing; the replacement is paid once, by its own word.
    expect(await payoutEvent('payout.paid', firstProvider, providerAccount, net, bookingId)).toBe(200);
    expect(await payoutEvent('payout.paid', secondProvider, providerAccount, net, bookingId)).toBe(200);
    const paid = await waitFor(
      () => readPayouts(host),
      listed => Array.isArray(listed.body) && listed.body.some(p => p.id === second.id && p.status === 'paid'),
    );
    expect(paid.body).toEqual([
      expect.objectContaining({ id: second.id, status: 'paid', amount: net }),
      expect.objectContaining({ id: firstId, status: 'failed', amount: net }),
    ]);
    expect(asked(bookingId)).toHaveLength(2);
  });

  it('holds the replacement while the host’s account is disabled, and opens it once the provider enables it again', async () => {
    const { host, bookingId, providerAccount, net } = await paidStay('disabled-after');
    enabledAccounts.add(providerAccount);
    expect(await accountUpdated('disabled-after', providerAccount, 'enabled')).toBe(200);
    await waitFor(
      () => readPayouts(host),
      listed => Array.isArray(listed.body) && listed.body.length === 1 && listed.body[0].status === 'pending',
    );
    const firstProvider = last.payout;

    // The provider disables the account, then says the payout failed: nothing is opened for the booking while it is disabled.
    expect(await accountUpdated('disabled-after', providerAccount, 'disabled')).toBe(200);
    enabledAccounts.delete(providerAccount);
    expect(await payoutEvent('payout.failed', firstProvider, providerAccount, net, bookingId)).toBe(200);
    await waitFor(
      () => readPayouts(host),
      listed => Array.isArray(listed.body) && listed.body.length === 1 && listed.body[0].status === 'failed',
    );
    await sleep(1500);
    expect(await readPayouts(host)).toEqual({
      status: 200,
      body: [expect.objectContaining({ bookingIds: [bookingId], amount: net, status: 'failed' })],
    });
    expect(asked(bookingId)).toEqual([`payout:${bookingId}:1`]);

    // The provider enables it again: the replacement is opened and asked under the next key, and is pending.
    enabledAccounts.add(providerAccount);
    expect(await accountUpdated('disabled-after', providerAccount, 'enabled')).toBe(200);
    const replaced = await waitFor(
      () => readPayouts(host),
      listed => Array.isArray(listed.body) && listed.body.length === 2 && listed.body.some(p => p.status === 'pending'),
    );
    expect(replaced.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ status: 'failed', amount: net }),
        expect.objectContaining({ status: 'pending', amount: net }),
      ]),
    );
    expect(asked(bookingId)).toEqual([`payout:${bookingId}:1`, `payout:${bookingId}:2`]);
  });
});
