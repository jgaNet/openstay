import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * A host is paid what a stay earned (feature 33, ADR 37): once the stay has begun, through the host's enabled account, the total less the
 * provider's fee and less what was refunded, once per booking, however often the sweep runs; pending until the provider says it was paid.
 * A host with no enabled account is waited for. A host lists their own payouts, the most recent first, and no one else's.
 */
const SECRET = 'whsec_payouts';
let app: FastifyApplication;
let api: string;
let provider: Server;
let sweep: import('@Contexts/Payments/Application/Sweeps/PayoutsSweep').PayoutsSweep;
let opened = 0;
const payoutAsks: { key: string; body: { account: string; amount: number; reference: string } }[] = [];

beforeAll(async () => {
  provider = createServer((request, response) => {
    let data = '';
    request.on('data', chunk => (data += chunk));
    request.on('end', () => {
      const json = { 'content-type': 'application/json' };
      const key = String(request.headers['idempotency-key'] ?? '');
      const body = JSON.parse(data || '{}');
      if (request.url === '/payouts') {
        const known = payoutAsks.find(ask => ask.key === key);
        if (!known) payoutAsks.push({ key, body });
        const index = payoutAsks.findIndex(ask => ask.key === key) + 1;
        response.writeHead(201, json).end(
          JSON.stringify({
            id: `po_${index}`,
            account: body.account,
            amount: body.amount,
            reference: body.reference,
            status: 'pending',
          }),
        );
        return;
      }
      if (request.url === '/accounts') {
        opened += 1;
        response.writeHead(201, json).end(
          JSON.stringify({
            id: `acct_${opened}`,
            status: 'pending',
            onboardingUrl: `https://provider.test/onboard/acct_${opened}`,
          }),
        );
        return;
      }
      const id = `pay_${payoutAsks.length + 100}`;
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

  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'openstay-payouts-')), 'openstay.sqlite');
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  const { createPayoutsSweep } = await import('@Contexts/Payments/module.local');
  sweep = createPayoutsSweep({ providerUrl: `http://127.0.0.1:${port}`, providerKey: 'key_test' });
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

/** A host opens the account with the provider, and the provider enables it: the host can be paid. */
async function enabledAccount(host: string): Promise<void> {
  expect((await command('POST', '/hosts/me/payout-account', undefined, host)).status).toBe('SUCCESS');
  const account = await (await call('GET', '/hosts/me/payout-account', undefined, host)).json();
  const done = await deliver({
    id: `evt_enable_${account.id}`,
    type: 'account.updated',
    created: now(),
    data: { id: account.id, status: 'enabled' },
  });
  expect(done.status).toBe('SUCCESS');
}

/** A listing of the host's, and a booking of it that starts `daysAhead` days from now, paid by the traveller at `fee`. Answers the booking. */
async function paidStay(host: string, traveller: string, daysAhead: number, fee: number) {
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
  expect((await command('POST', `/listings/${listingId}/publish`, undefined, host)).status).toBe('SUCCESS');
  const quoted = await command(
    'POST',
    '/quotes',
    { listingId, checkIn: dayFromToday(daysAhead), checkOut: dayFromToday(daysAhead + 2), guests: 2 },
    traveller,
  );
  const bookingId = (await command('POST', '/bookings', { quoteId: quoted.result }, traveller)).result as string;
  const total = (await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json()).total as number;

  const started = await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller);
  const providerPaymentId = (started.result as { paymentId: string }).paymentId;
  const done = await deliver({
    id: `evt_paid_${providerPaymentId}`,
    type: 'payment.succeeded',
    created: now(),
    data: { id: providerPaymentId, reference: bookingId, amount: total, fee },
  });
  expect(done.status).toBe('SUCCESS');
  return { bookingId, total };
}

/** The sweep as the jobs timer runs it, at a time after the stay has begun (the sweep takes its time as a parameter). */
const afterCheckIn = () => new Date(Date.now() + 3 * DAY_MS);

async function payouts(token: string) {
  const response = await call('GET', '/hosts/me/payouts', undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as { id: string; bookingIds: string[]; amount: number; status: string; at: string }[];
}

describe('a host is paid what a stay earned', () => {
  it('is paid the total less the fee, pending until the provider says so, once however often the sweep runs', async () => {
    const host = await accountWith('ines.payouts@example.org', ['host']);
    const traveller = await accountWith('tomas.payouts@example.org', ['traveller']);
    await enabledAccount(host);
    const { bookingId, total } = await paidStay(host, traveller, 1, 300);

    // Before the stay has begun nothing is paid.
    expect(await sweep.run(app.executionContext('test-early'))).toBe(0);
    expect(await payouts(host)).toEqual([]);

    expect(await sweep.run(app.executionContext('test-due'), afterCheckIn())).toBe(1);
    expect(await sweep.run(app.executionContext('test-again'), afterCheckIn())).toBe(0);
    expect(payoutAsks.filter(ask => ask.body.reference === bookingId)).toHaveLength(1);

    const [listed] = await payouts(host);
    expect(listed).toMatchObject({ bookingIds: [bookingId], amount: total - 300, status: 'pending' });

    const asked = payoutAsks.find(ask => ask.body.reference === bookingId)!;
    expect(asked.key).toBe(`payout:${bookingId}`);
    expect(asked.body.amount).toBe(total - 300);

    const done = await deliver({
      id: `evt_po_paid_${listed.id}`,
      type: 'payout.paid',
      created: now(),
      data: {
        id: `po_${payoutAsks.findIndex(ask => ask.key === asked.key) + 1}`,
        amount: total - 300,
        reference: bookingId,
        status: 'paid',
      },
    });
    expect(done.status).toBe('SUCCESS');
    expect((await payouts(host))[0].status).toBe('paid');

    // Another host, and the traveller, see none of it.
    const other = await accountWith('other.payouts@example.org', ['host']);
    expect(await payouts(other)).toEqual([]);
    expect(await payouts(traveller)).toEqual([]);
  });

  it('waits for the host to have an enabled account, then pays once', async () => {
    const host = await accountWith('fresh.payouts@example.org', ['host']);
    const traveller = await accountWith('ana.payouts@example.org', ['traveller']);
    expect((await command('POST', '/hosts/me/payout-account', undefined, host)).status).toBe('SUCCESS');
    const { bookingId } = await paidStay(host, traveller, 1, 0);

    expect(await sweep.run(app.executionContext('test-pending'), afterCheckIn())).toBe(0);
    expect(payoutAsks.some(ask => ask.body.reference === bookingId)).toBe(false);

    const account = await (await call('GET', '/hosts/me/payout-account', undefined, host)).json();
    expect(
      (
        await deliver({
          id: `evt_enable_late_${account.id}`,
          type: 'account.updated',
          created: now(),
          data: { id: account.id, status: 'enabled' },
        })
      ).status,
    ).toBe('SUCCESS');

    expect(await sweep.run(app.executionContext('test-enabled'), afterCheckIn())).toBe(1);
    expect(await sweep.run(app.executionContext('test-enabled-again'), afterCheckIn())).toBe(0);
    expect(await payouts(host)).toHaveLength(1);
  });

  it('is paid again at the next run when the provider failed it, and never both read paid (ADR 38)', async () => {
    const host = await accountWith('retry.payouts@example.org', ['host']);
    const traveller = await accountWith('ruth.payouts@example.org', ['traveller']);
    await enabledAccount(host);
    const { bookingId, total } = await paidStay(host, traveller, 1, 0);

    expect(await sweep.run(app.executionContext('test-first'), afterCheckIn())).toBe(1);
    const firstAsk = payoutAsks.find(ask => ask.body.reference === bookingId)!;
    const firstProviderId = `po_${payoutAsks.findIndex(ask => ask.key === firstAsk.key) + 1}`;

    const failed = await deliver({
      id: `evt_po_failed_${firstProviderId}`,
      type: 'payout.failed',
      created: now(),
      data: { id: firstProviderId, amount: total, reference: bookingId, status: 'failed' },
    });
    expect(failed.status).toBe('SUCCESS');
    expect((await payouts(host)).map(p => p.status)).toEqual(['failed']);

    // A disabled account holds what is due.
    const account = await (await call('GET', '/hosts/me/payout-account', undefined, host)).json();
    await deliver({
      id: `evt_disable_${account.id}`,
      type: 'account.updated',
      created: now() + 10,
      data: { id: account.id, status: 'disabled' },
    });
    expect(await sweep.run(app.executionContext('test-held'), afterCheckIn())).toBe(0);
    expect(payoutAsks.filter(ask => ask.body.reference === bookingId)).toHaveLength(1);
    await deliver({
      id: `evt_enable_again_${account.id}`,
      type: 'account.updated',
      created: now() + 20,
      data: { id: account.id, status: 'enabled' },
    });

    // The next run asks for a new payout, under its own key.
    expect(await sweep.run(app.executionContext('test-retry'), afterCheckIn())).toBe(1);
    expect(await sweep.run(app.executionContext('test-retry-again'), afterCheckIn())).toBe(0);
    const asks = payoutAsks.filter(ask => ask.body.reference === bookingId);
    expect(asks.map(ask => ask.key)).toEqual([`payout:${bookingId}`, `payout:${bookingId}:2`]);
    expect(asks[1].body.amount).toBe(total);

    // A late word that the failed payout was paid changes nothing; the replacement's word does.
    await deliver({
      id: `evt_po_late_${firstProviderId}`,
      type: 'payout.paid',
      created: now(),
      data: { id: firstProviderId, amount: total, reference: bookingId, status: 'paid' },
    });
    const secondProviderId = `po_${payoutAsks.findIndex(ask => ask.key === asks[1].key) + 1}`;
    await deliver({
      id: `evt_po_paid_${secondProviderId}`,
      type: 'payout.paid',
      created: now(),
      data: { id: secondProviderId, amount: total, reference: bookingId, status: 'paid' },
    });

    const listed = await payouts(host);
    expect(listed.map(p => p.status).sort()).toEqual(['failed', 'paid']);
    expect(listed.filter(p => p.status === 'paid')).toHaveLength(1);
    expect(listed.every(p => p.bookingIds.length === 1 && p.bookingIds[0] === bookingId)).toBe(true);
  });

  it('refuses a listing of payouts to someone who is not signed in', async () => {
    expect((await call('GET', '/hosts/me/payouts')).status).toBe(401);
  });
});
