import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * A traveller's bank may take a payment back (feature 39): a dispute the provider opens reads the booking's payment disputed, and holds the
 * host's payout while it is open. Won, the payout goes ahead as before; lost, the host is paid nothing more for the booking, and the
 * statement shows the disputed amount. A dispute on a booking already paid out changes no payout, and a lost one still shows on the
 * statement. A word the provider repeats changes nothing.
 */
const SECRET = 'whsec_disputes';
let app: FastifyApplication;
let api: string;
let provider: Server;
let sweep: import('@Contexts/Payments/Application/Sweeps/PayoutsSweep').PayoutsSweep;
let opened = 0;
let started = 0;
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
      // Each payment the provider opens has its own id, so each one's webhooks are told apart.
      started += 1;
      const id = `pay_${started}`;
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

  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'openstay-disputes-')), 'openstay.sqlite');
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

/** A listing of the host's, and a booking of it that starts `daysAhead` days from now, paid by the traveller. Answers the booking and the provider's payment. */
async function paidStay(host: string, traveller: string, daysAhead: number, fee: number) {
  const created = await command(
    'POST',
    '/listings',
    {
      title: 'River loft',
      city: 'Porto',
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
  return { bookingId, total, providerPaymentId };
}

/** The sweep as the jobs timer runs it, at a time after the stay has begun. */
const afterCheckIn = () => new Date(Date.now() + 3 * DAY_MS);

async function payouts(token: string) {
  const response = await call('GET', '/hosts/me/payouts', undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as { id: string; bookingIds: string[]; amount: number; status: string }[];
}

type Statement = { lines: { type: string; bookingId: string; amount: number }[]; balance: number };

async function statement(token: string): Promise<Statement> {
  const range = new URLSearchParams({ from: dayFromToday(-1), to: dayFromToday(1) }).toString();
  const response = await call('GET', `/hosts/me/statement?${range}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Statement;
}

async function bookingAs(token: string, bookingId: string) {
  const response = await call('GET', `/bookings/${bookingId}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as {
    payment: { disputed: boolean; dispute?: { outcome: string }; status: string };
  };
}

/** The provider opens a dispute on the payment, and later closes it with the outcome. */
const opensDispute = (id: string, providerPaymentId: string, amount: number) =>
  deliver({
    id: `evt_${id}_created`,
    type: 'dispute.created',
    created: now(),
    data: { id, payment: providerPaymentId, amount },
  });

const closesDispute = (id: string, providerPaymentId: string, amount: number, result: 'won' | 'lost') =>
  deliver({
    id: `evt_${id}_closed`,
    type: 'dispute.closed',
    created: now(),
    data: { id, payment: providerPaymentId, amount, outcome: result },
  });

describe('a disputed payment holds its payout', () => {
  it('reads disputed while open, pays nothing, and is paid as before once won', async () => {
    const host = await accountWith('ines.disputes@example.org', ['host']);
    const traveller = await accountWith('tomas.disputes@example.org', ['traveller']);
    await enabledAccount(host);
    const { bookingId, total, providerPaymentId } = await paidStay(host, traveller, 1, 0);

    expect((await opensDispute('dp_won', providerPaymentId, total)).status).toBe('SUCCESS');
    expect((await bookingAs(traveller, bookingId)).payment).toMatchObject({ disputed: true });
    expect((await bookingAs(traveller, bookingId)).payment.dispute).toBeUndefined();

    expect(await sweep.run(app.executionContext('test-held'), afterCheckIn())).toBe(0);
    expect(await payouts(host)).toEqual([]);

    expect((await closesDispute('dp_won', providerPaymentId, total, 'won')).status).toBe('SUCCESS');
    const won = await bookingAs(traveller, bookingId);
    expect(won.payment).toMatchObject({ disputed: false, dispute: { outcome: 'won' } });

    expect(await sweep.run(app.executionContext('test-won'), afterCheckIn())).toBe(1);
    expect(await payouts(host)).toMatchObject([{ bookingIds: [bookingId], amount: total, status: 'pending' }]);
    // A won dispute is no line on the statement.
    expect((await statement(host)).lines.filter(line => line.type === 'dispute')).toEqual([]);
  });

  it('is paid nothing more once lost, and the statement shows the disputed amount', async () => {
    const host = await accountWith('ana.disputes@example.org', ['host']);
    const traveller = await accountWith('bruno.disputes@example.org', ['traveller']);
    await enabledAccount(host);
    const { bookingId, total, providerPaymentId } = await paidStay(host, traveller, 1, 300);

    await opensDispute('dp_lost', providerPaymentId, total);
    expect((await closesDispute('dp_lost', providerPaymentId, total, 'lost')).status).toBe('SUCCESS');
    expect((await bookingAs(traveller, bookingId)).payment).toMatchObject({
      disputed: false,
      dispute: { outcome: 'lost' },
    });

    expect(await sweep.run(app.executionContext('test-lost'), afterCheckIn())).toBe(0);
    expect(await payouts(host)).toEqual([]);
    expect(payoutAsks.some(ask => ask.body.reference === bookingId)).toBe(false);

    const shown = await statement(host);
    expect(shown.lines.filter(line => line.bookingId === bookingId).map(line => [line.type, line.amount])).toEqual([
      ['charge', total],
      ['fee', -300],
      ['dispute', -total],
    ]);

    // A word the provider repeats, under another id, writes its line once.
    await deliver({
      id: 'evt_dp_lost_closed_again',
      type: 'dispute.closed',
      created: now(),
      data: { id: 'dp_lost', payment: providerPaymentId, amount: total, outcome: 'lost' },
    });
    const again = await statement(host);
    expect(again.lines.filter(line => line.type === 'dispute')).toHaveLength(1);
  });

  it('changes no payout for a dispute on a booking already paid out, and the lost one still shows on the statement', async () => {
    const host = await accountWith('retry.disputes@example.org', ['host']);
    const traveller = await accountWith('ruth.disputes@example.org', ['traveller']);
    await enabledAccount(host);
    const { bookingId, total, providerPaymentId } = await paidStay(host, traveller, 1, 0);

    expect(await sweep.run(app.executionContext('test-paid-out'), afterCheckIn())).toBe(1);
    const asksBefore = payoutAsks.filter(ask => ask.body.reference === bookingId).length;

    await opensDispute('dp_late', providerPaymentId, total);
    await closesDispute('dp_late', providerPaymentId, total, 'lost');

    expect(await sweep.run(app.executionContext('test-paid-out-again'), afterCheckIn())).toBe(0);
    expect(payoutAsks.filter(ask => ask.body.reference === bookingId)).toHaveLength(asksBefore);
    expect(await payouts(host)).toHaveLength(1);

    const shown = await statement(host);
    expect(shown.lines).toContainEqual({ type: 'dispute', bookingId, amount: -total, at: expect.any(String) });
  });

  it('refuses a listing of a dispute to someone who is not signed in', async () => {
    const range = new URLSearchParams({ from: dayFromToday(-1), to: dayFromToday(1) }).toString();
    expect((await call('GET', `/hosts/me/statement?${range}`)).status).toBe(401);
  });
});
