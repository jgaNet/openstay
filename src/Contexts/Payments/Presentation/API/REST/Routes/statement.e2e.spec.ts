import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * A host reads the statement of their bookings (feature 35, ADR 39): each charge and the provider's fee for it, each refund and each
 * payout, once the provider has confirmed it, at the time the provider said so, oldest first, and the balance up to the range's end.
 * A pending refund or payout is not on it; a range that is not a range of days is refused; a host reads only their own lines.
 */
const SECRET = 'whsec_statement';
const DAY_MS = 86_400_000;
let app: FastifyApplication;
let api: string;
let provider: Server;
let payouts: import('@Contexts/Payments/Application/Sweeps/PayoutsSweep').PayoutsSweep;
let refunds: import('@Contexts/Payments/Application/Sweeps/RequestRefundsSweep').RequestRefundsSweep;
let opened = 0;
let started = 0;
const payoutAsks: { key: string; body: { account: string; amount: number; reference: string } }[] = [];
const refundAsks: { key: string; body: { payment: string; amount: number; reference: string } }[] = [];

beforeAll(async () => {
  provider = createServer((request, response) => {
    let data = '';
    request.on('data', chunk => (data += chunk));
    request.on('end', () => {
      const json = { 'content-type': 'application/json' };
      const key = String(request.headers['idempotency-key'] ?? '');
      const body = JSON.parse(data || '{}');
      if (request.url === '/payouts') {
        if (!payoutAsks.some(ask => ask.key === key)) payoutAsks.push({ key, body });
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
      if (request.url === '/refunds') {
        refundAsks.push({ key, body });
        const id = `re_${refundAsks.length}`;
        response.writeHead(201, json).end(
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

  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'openstay-statement-')), 'openstay.sqlite');
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  const { createPayoutsSweep, createRequestRefundsSweep } = await import('@Contexts/Payments/module.local');
  payouts = createPayoutsSweep({ providerUrl: `http://127.0.0.1:${port}`, providerKey: 'key_test' });
  refunds = createRequestRefundsSweep({ providerUrl: `http://127.0.0.1:${port}`, providerKey: 'key_test' });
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

const dayFromToday = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
const now = () => Math.floor(Date.now() / 1000);
/** The sweeps as the jobs timer runs them, at a time after the stay has begun. */
const afterCheckIn = () => new Date(Date.now() + 3 * DAY_MS);
/** Today, in UTC, is inside this range: from the day before, up to the day after. */
const around = { from: dayFromToday(-1), to: dayFromToday(2) };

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

/** A listing and a booking of it that starts `daysAhead` days from now, paid by the traveller at `fee`. Answers the booking. */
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
  return { bookingId, total, providerPaymentId };
}

async function statement(token: string | undefined, range: { from: string; to: string }) {
  return call('GET', `/hosts/me/statement?${new URLSearchParams(range).toString()}`, undefined, token);
}

type Statement = { lines: { at: string; type: string; bookingId: string; amount: number }[]; balance: number };

async function shown(token: string, range = around): Promise<Statement> {
  const response = await statement(token, range);
  expect(response.status).toBe(200);
  return (await response.json()) as Statement;
}

/** The lines of a statement as the test reads them: the kind, the booking and the amount, in the order shown. */
const kinds = (s: Statement) => s.lines.map(line => [line.type, line.bookingId, line.amount]);

describe("a host's statement", () => {
  it('lists the charge and the fee once paid, the payout once the provider says it was paid, and the balance', async () => {
    const host = await accountWith('ana.statement@example.org', ['host']);
    const traveller = await accountWith('bruno.statement@example.org', ['traveller']);
    await enabledAccount(host);
    const { bookingId, total } = await paidStay(host, traveller, 2, 300);

    const paid = await shown(host);
    expect(kinds(paid)).toEqual([
      ['charge', bookingId, total],
      ['fee', bookingId, -300],
    ]);
    expect(paid.lines[0].at).toBe(paid.lines[1].at);
    expect(paid.balance).toBe(total - 300);

    // The sweep asks for the payout; until the provider says it was paid, the statement does not show it.
    expect(await payouts.run(app.executionContext('statement-payout'), afterCheckIn())).toBeGreaterThanOrEqual(1);
    expect(kinds(await shown(host))).toHaveLength(2);

    const payoutId = `po_${payoutAsks.findIndex(ask => ask.body.reference === bookingId) + 1}`;
    const done = await deliver({
      id: `evt_po_paid_${payoutId}`,
      type: 'payout.paid',
      created: now(),
      data: { id: payoutId },
    });
    expect(done.status).toBe('SUCCESS');

    const settled = await shown(host);
    expect(kinds(settled)).toEqual([
      ['charge', bookingId, total],
      ['fee', bookingId, -300],
      ['payout', bookingId, -(total - 300)],
    ]);
    expect(settled.balance).toBe(0);
  });

  it('shows no fee when the provider charged none, and a refund only once the provider says it was refunded', async () => {
    const host = await accountWith('carla.statement@example.org', ['host']);
    const traveller = await accountWith('diogo.statement@example.org', ['traveller']);
    const { bookingId, total } = await paidStay(host, traveller, 2, 0);
    expect(kinds(await shown(host))).toEqual([['charge', bookingId, total]]);

    expect(
      (await command('POST', `/bookings/${bookingId}/refunds`, { amount: 5000, reason: 'Late check-out' }, host))
        .status,
    ).toBe('SUCCESS');
    expect(await refunds.run(app.executionContext('statement-refund'))).toBe(1);
    expect(kinds(await shown(host))).toEqual([['charge', bookingId, total]]);

    const refundId = `re_${refundAsks.findIndex(ask => ask.body.reference === bookingId) + 1}`;
    const done = await deliver({
      id: `evt_refund_${refundId}`,
      type: 'refund.succeeded',
      created: now(),
      data: { id: refundId, reference: bookingId, amount: 5000, status: 'succeeded' },
    });
    expect(done.status).toBe('SUCCESS');

    const after = await shown(host);
    expect(kinds(after)).toEqual([
      ['charge', bookingId, total],
      ['refund', bookingId, -5000],
    ]);
    expect(after.balance).toBe(total - 5000);
  });

  it('writes a provider word once: a second payment that is paid again adds no line', async () => {
    const host = await accountWith('elisa.statement@example.org', ['host']);
    const traveller = await accountWith('filipe.statement@example.org', ['traveller']);
    const { bookingId, total, providerPaymentId } = await paidStay(host, traveller, 2, 300);

    const again = await deliver({
      id: `evt_paid_again_${providerPaymentId}`,
      type: 'payment.succeeded',
      created: now(),
      data: { id: providerPaymentId, reference: bookingId, amount: total, fee: 300 },
    });
    expect(again.status).toBe('SUCCESS');
    expect(kinds(await shown(host))).toEqual([
      ['charge', bookingId, total],
      ['fee', bookingId, -300],
    ]);
  });

  it('shows a host only their own lines, and nothing for a host with no bookings', async () => {
    const host = await accountWith('gil.statement@example.org', ['host']);
    const traveller = await accountWith('helena.statement@example.org', ['traveller']);
    await paidStay(host, traveller, 2, 300);

    const stranger = await accountWith('ines.statement@example.org', ['host']);
    expect(await shown(stranger)).toEqual({ lines: [], balance: 0 });
  });

  it('answers the lines of the days from `from` up to the day before `to`, and the balance of every line before `to`', async () => {
    const host = await accountWith('joana.statement@example.org', ['host']);
    const traveller = await accountWith('kiko.statement@example.org', ['traveller']);
    const { bookingId, total } = await paidStay(host, traveller, 2, 300);

    const tomorrow = { from: dayFromToday(1), to: dayFromToday(2) };
    const beforeToday = { from: dayFromToday(-3), to: dayFromToday(0) };
    expect(await shown(host, tomorrow)).toEqual({ lines: [], balance: total - 300 });
    expect(await shown(host, beforeToday)).toEqual({ lines: [], balance: 0 });
    expect(kinds(await shown(host, { from: dayFromToday(0), to: dayFromToday(1) }))).toEqual([
      ['charge', bookingId, total],
      ['fee', bookingId, -300],
    ]);
  });

  it('refuses a range that is not a range of real days, and asks for a signed-in host', async () => {
    const host = await accountWith('lara.statement@example.org', ['host']);

    expect((await statement(host, { from: '2026-02-30', to: '2026-03-02' })).status).toBe(400);
    expect((await statement(host, { from: dayFromToday(1), to: dayFromToday(1) })).status).toBe(400);
    expect((await statement(host, { from: dayFromToday(2), to: dayFromToday(1) })).status).toBe(400);
    expect((await statement(host, { from: dayFromToday(0), to: dayFromToday(366) })).status).toBe(400);
    expect((await statement(host, { from: dayFromToday(0), to: dayFromToday(365) })).status).toBe(200);
    expect((await call('GET', '/hosts/me/statement?from=2026-01-01', undefined, host)).status).toBe(400);
    expect((await statement(undefined, around)).status).toBe(401);
  });
});
