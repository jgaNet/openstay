import { createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * A host reads the tourist tax collected per city over a month (feature 38): the tax of the stays paid through the provider whose
 * check-in is in the month, in alphabetical order, with only the cities that collected something. A stay that was never paid counts
 * nothing, and a host reads only their own stays. A refund returns the tax first, so a cancelled stay whose refund covers its tax
 * collects nothing once the provider says the refund succeeded.
 */
const SECRET = 'whsec_tourist_tax';
const DAY_MS = 86_400_000;
let app: FastifyApplication;
let api: string;
let provider: Server;
let refunds: import('@Contexts/Payments/Application/Sweeps/RequestRefundsSweep').RequestRefundsSweep;
let started = 0;
const refundAsks: { key: string; body: { payment: string; amount: number; reference: string } }[] = [];

beforeAll(async () => {
  provider = createServer((request, response) => {
    let data = '';
    request.on('data', chunk => (data += chunk));
    request.on('end', () => {
      const json = { 'content-type': 'application/json' };
      const key = String(request.headers['idempotency-key'] ?? '');
      const body = JSON.parse(data || '{}');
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

  process.env.DATABASE_PATH = join(mkdtempSync(join(tmpdir(), 'openstay-tourist-tax-')), 'openstay.sqlite');
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  const { createRequestRefundsSweep } = await import('@Contexts/Payments/module.local');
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
/** Every stay of these tests checks in the same day, so one month holds them all. */
const CHECK_IN = dayFromToday(2);
const MONTH = CHECK_IN.slice(0, 7);
/** Two guests for two nights at 500 cents each per guest and night: 2,000 cents of tourist tax. */
const TAX = 2 * 2 * 500;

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

/** A listing in `city` with its tourist tax declared, and a booking of it checking in on CHECK_IN, paid when `pay` is true. */
async function stay(host: string, traveller: string, city: string, pay: boolean) {
  const listingId = (
    await command(
      'POST',
      '/listings',
      {
        title: 'Stone cottage',
        city,
        capacity: 2,
        nightlyPrice: 18000,
        cleaningFee: 0,
        cancellationPolicy: 'moderate',
      },
      host,
    )
  ).result as string;
  expect((await command('POST', `/listings/${listingId}/publish`, undefined, host)).status).toBe('SUCCESS');
  expect((await command('PUT', `/listings/${listingId}/tourist-tax`, { perGuestPerNight: 500 }, host)).status).toBe(
    'SUCCESS',
  );
  const quoted = await command(
    'POST',
    '/quotes',
    { listingId, checkIn: CHECK_IN, checkOut: dayFromToday(4), guests: 2 },
    traveller,
  );
  const bookingId = (await command('POST', '/bookings', { quoteId: quoted.result }, traveller)).result as string;
  if (!pay) return bookingId;

  const total = (await (await call('GET', `/bookings/${bookingId}`, undefined, traveller)).json()).total as number;
  const providerPaymentId = (
    (await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).result as { paymentId: string }
  ).paymentId;
  const done = await deliver({
    id: `evt_paid_${providerPaymentId}`,
    type: 'payment.succeeded',
    created: now(),
    data: { id: providerPaymentId, reference: bookingId, amount: total, fee: 0 },
  });
  expect(done.status).toBe('SUCCESS');
  return bookingId;
}

async function taxOf(token: string | undefined, month = MONTH) {
  return call('GET', `/hosts/me/tourist-tax?${new URLSearchParams({ month }).toString()}`, undefined, token);
}

async function collected(token: string, month = MONTH): Promise<{ city: string; collected: number }[]> {
  const response = await taxOf(token, month);
  expect(response.status).toBe(200);
  return response.json();
}

describe("a host's tourist tax collected", () => {
  it('counts the tax of the paid stays of the month per city, in alphabetical order, and nothing else', async () => {
    const host = await accountWith('ines.tax@example.org', ['host']);
    const other = await accountWith('kiri.tax@example.org', ['host']);
    const traveller = await accountWith('joao.tax@example.org', ['traveller']);

    await stay(host, traveller, 'Coimbra', true);
    await stay(host, traveller, 'Aveiro', true);
    await stay(host, traveller, 'Aveiro', false); // never paid: counts nothing
    await stay(other, traveller, 'Porto', true);

    expect(await collected(host)).toEqual([
      { city: 'Aveiro', collected: TAX },
      { city: 'Coimbra', collected: TAX },
    ]);
    expect(await collected(other)).toEqual([{ city: 'Porto', collected: TAX }]);
    // A month without a check-in of these stays collects nothing, and a stay's tax is read for its check-in's month.
    expect(await collected(host, '2001-01')).toEqual([]);
  });

  it('does not collect the tax a refund returned, and counts the tax still held while the refund is owed', async () => {
    const host = await accountWith('lia.tax@example.org', ['host']);
    const traveller = await accountWith('mano.tax@example.org', ['traveller']);
    const bookingId = await stay(host, traveller, 'Evora', true);
    expect(await collected(host)).toEqual([{ city: 'Evora', collected: TAX }]);

    // The traveller cancels a paid stay two days before check-in: the refund owed covers the tax in full (ADR 9).
    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe('SUCCESS');
    expect(await collected(host)).toEqual([{ city: 'Evora', collected: TAX }]);

    expect(await refunds.run(app.executionContext('tourist-tax-refund'))).toBeGreaterThanOrEqual(1);
    expect(await collected(host)).toEqual([{ city: 'Evora', collected: TAX }]);

    const ask = refundAsks.find(item => item.body.reference === bookingId);
    const refundId = `re_${refundAsks.indexOf(ask!) + 1}`;
    const done = await deliver({
      id: `evt_refund_${refundId}`,
      type: 'refund.succeeded',
      created: now(),
      data: { id: refundId, reference: bookingId, amount: ask!.body.amount, status: 'succeeded' },
    });
    expect(done.status).toBe('SUCCESS');
    expect(await collected(host)).toEqual([]);
  });

  it('answers only a signed-in host, and refuses a month that is not a real month', async () => {
    const host = await accountWith('nuno.tax@example.org', ['host']);
    expect((await taxOf(undefined)).status).toBe(401);
    expect((await taxOf(host, '2026-13')).status).toBe(400);
    expect((await taxOf(host, '2026-1')).status).toBe(400);
  });
});
