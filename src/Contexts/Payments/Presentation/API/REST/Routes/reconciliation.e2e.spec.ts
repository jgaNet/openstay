import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * An administrator reconciles a day (feature 37, ADR 41): the provider's transactions of the day, compared with the ledger, pair by
 * pair. Only an account whose email is in ADMIN_EMAILS reconciles; anyone else is refused, and a day that is not a day is refused
 * before the provider is asked.
 */
const SECRET = 'whsec_reconciliation';
const DAY_MS = 86_400_000;
const today = () => new Date().toISOString().slice(0, 10);
let app: FastifyApplication;
let api: string;
let provider: Server;
let providerDays: string[] = [];
let providerTransactions: {
  id: string;
  type: string;
  amount: number;
  reference: string;
  object: string;
  at: string;
}[] = [];
let started = 0;

beforeAll(async () => {
  provider = createServer((request, response) => {
    let data = '';
    request.on('data', chunk => (data += chunk));
    request.on('end', () => {
      const json = { 'content-type': 'application/json' };
      if (request.method === 'GET' && request.url?.startsWith('/transactions')) {
        providerDays.push(new URL(request.url, 'http://provider.test').searchParams.get('date') ?? '');
        response.writeHead(200, json).end(JSON.stringify(providerTransactions));
        return;
      }
      const body = JSON.parse(data || '{}');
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

  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'openstay-reconciliation-')), 'openstay.sqlite');
  process.env.ADMIN_EMAILS = 'ops.admin@example.org, Boss@Example.org';
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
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

/** A listing, and a booking of it paid by the traveller at `fee` today, so the ledger holds its charge and fee for today. */
async function paidStay(host: string, traveller: string, fee: number): Promise<{ bookingId: string; total: number }> {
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
    { listingId, checkIn: dayFromToday(2), checkOut: dayFromToday(4), guests: 2 },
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

async function reconcile(token: string | undefined, date: string) {
  return call('GET', `/admin/reconciliation?${new URLSearchParams({ date }).toString()}`, undefined, token);
}

describe('the reconciliation of a day', () => {
  it('is for administrators only: a stranger or a host is refused, a day that is not a day is refused', async () => {
    const host = await accountWith('ana.reconcile@example.org', ['host']);
    const admin = await accountWith('ops.admin@example.org', ['traveller']);
    providerDays = [];

    expect((await reconcile(undefined, today())).status).toBe(401);
    expect((await reconcile(host, today())).status).toBe(403);
    expect((await call('GET', `/admin/reconciliation?date=${today()}`, undefined, host)).status).toBe(403);
    expect((await reconcile(admin, '2026-02-30')).status).toBe(400);
    expect((await call('GET', '/admin/reconciliation', undefined, admin)).status).toBe(400);
    expect(providerDays).toEqual([]);

    const allowed = await reconcile(admin, today());
    expect(allowed.status).toBe(200);
    expect(providerDays).toEqual([today()]);
  });

  it('matches the pairs that agree, and shows nothing when the provider and the ledger say the same', async () => {
    const host = await accountWith('ines.reconcile@example.org', ['host']);
    const traveller = await accountWith('tomas.reconcile@example.org', ['traveller']);
    const admin = await accountWith('boss@example.org', ['traveller']);
    const { bookingId, total } = await paidStay(host, traveller, 300);

    providerTransactions = [
      {
        id: 'tx_1',
        type: 'charge',
        amount: total,
        reference: bookingId,
        object: 'pay_1',
        at: new Date().toISOString(),
      },
      { id: 'tx_2', type: 'fee', amount: -300, reference: bookingId, object: 'pay_1', at: new Date().toISOString() },
    ];
    const same = await reconcile(admin, today());
    expect(same.status).toBe(200);
    expect(await same.json()).toEqual({ date: today(), matched: 2, mismatches: [] });
  });

  it('shows each mismatch with both amounts, null on the side that has none', async () => {
    const host = await accountWith('ruth.reconcile@example.org', ['host']);
    const traveller = await accountWith('ivo.reconcile@example.org', ['traveller']);
    // The administrator signed up in the first test: this one signs in to the account that exists.
    const { token: admin } = await (
      await call('POST', '/accounts/login', { email: 'ops.admin@example.org', password: 'correct horse' })
    ).json();
    const { bookingId, total } = await paidStay(host, traveller, 300);

    // The provider says the charge was one cent more, reports a refund OpenStay never saw, and omits the fee OpenStay holds.
    providerTransactions = [
      {
        id: 'tx_3',
        type: 'charge',
        amount: total + 1,
        reference: bookingId,
        object: 'pay_2',
        at: new Date().toISOString(),
      },
      { id: 'tx_4', type: 'refund', amount: -50, reference: bookingId, object: 're_9', at: new Date().toISOString() },
    ];
    const shown = await reconcile(admin, today());
    expect(shown.status).toBe(200);
    const body = (await shown.json()) as { matched: number; mismatches: unknown[] };
    expect(body.matched).toBe(0);
    expect(body.mismatches).toEqual(
      expect.arrayContaining([
        { type: 'charge', reference: bookingId, provider: total + 1, openstay: total },
        { type: 'fee', reference: bookingId, provider: null, openstay: -300 },
        { type: 'refund', reference: bookingId, provider: -50, openstay: null },
      ]),
    );
  });
});
