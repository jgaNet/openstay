import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/**
 * The probes and the clean stop (ADR 200), on the application as it runs: the probes answer outside the API and its limits; a
 * stopping application says it is not ready; and a stop that comes while a command waits for the payment provider lets that
 * command's transaction end before the database is closed, so that what the provider did is kept. The provider is a fake that
 * answers a payment slowly.
 */
const PROVIDER_KEY = 'sk_test_health';
const WEBHOOK_SECRET = 'whsec_test_health';
const ADMIN = 'health-admin-e2e@example.com';
const SLOW_PAYMENT_MS = 1500;

let provider: Server;
let providerUrl: string;
let counter = 0;
let lastAccount = '';
let paymentAsked: () => void = () => undefined;

beforeAll(async () => {
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const send = (status: number, body: unknown) =>
        response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) return send(401, { error: 'key' });
      const body = JSON.parse(raw) as { amount: number; reference: string };
      counter += 1;
      if (request.url === '/accounts') {
        lastAccount = `acct_${counter}`;
        return send(201, {
          id: lastAccount,
          status: 'pending',
          onboardingUrl: `https://provider.test/onboard/${lastAccount}`,
        });
      }
      paymentAsked();
      const payment = {
        id: `pay_${counter}`,
        amount: body.amount,
        reference: body.reference,
        status: 'requires_payment',
        payUrl: `https://provider.test/pay/pay_${counter}`,
      };
      return void setTimeout(() => send(201, payment), SLOW_PAYMENT_MS);
    });
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
  providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>(resolve => provider.close(() => resolve()));
});

let databaseUrl: string;
let administrators: ReturnType<typeof administratorSignUp>;
let app: FastifyApplication;
let api: string;

const open = async () => {
  app = await createApplication({
    databaseUrl,
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
    paymentWebhookSecret: WEBHOOK_SECRET,
    adminEmails: ADMIN,
    mailFrom: 'Akoste <akoste@health.test>',
    mailer: async () => undefined,
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
};

beforeAll(async () => {
  databaseUrl = await createEphemeralUrl();
  administrators = administratorSignUp(databaseUrl, ADMIN);
  await open();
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
  for (let attempt = 0; attempt < 2000; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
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

const signIn = async (email: string) =>
  (
    (await (await request('POST', '/accounts/login', { email, password: 'a-long-password' })).json()) as {
      token: string;
    }
  ).token;

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  return signIn(email);
}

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

const dayFromNow = (days: number) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);

it('answers the probes outside the API, unlimited, and says it is not ready once it stops', async () => {
  const live = await fetch(`${app.address}/health/live`);
  expect(live.status).toBe(200);
  expect(await live.json()).toEqual({ status: 'ok' });
  for (let i = 0; i < 3; i++) {
    const ready = await fetch(`${app.address}/health/ready`);
    expect(ready.status).toBe(200);
    expect(ready.headers.get('x-ratelimit-limit')).toBeNull();
  }

  app.beginStopping();
  const stopping = await fetch(`${app.address}/health/ready`);
  expect(stopping.status).toBe(503);
  expect(await stopping.json()).toEqual({ status: 'unavailable', reason: 'stopping' });
  expect((await fetch(`${app.address}/health/live`)).status).toBe(200);
  // A stopping application still answers the requests it gets, while they move elsewhere.
  expect((await request('POST', '/accounts/login', { email: 'nobody@example.com', password: 'x' })).status).toBe(401);
});

it('keeps what a command waiting for the provider did when the application stops in the meantime', async () => {
  await app.stop();
  await open();
  const host = await account('host-health-e2e@example.com', ['host']);
  const traveller = await account('traveller-health-e2e@example.com', ['traveller']);
  const listingId = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A flat by the harbour',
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
  expect((await command('POST', '/hosts/me/payout-account', undefined, host)).status).toBe('SUCCESS');
  expect(
    await webhook({
      id: 'evt_health_account',
      type: 'account.updated',
      created: 1,
      data: { id: lastAccount, status: 'enabled' },
    }),
  ).toBe(200);
  const quoteId = (
    await command(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromNow(10), checkOut: dayFromNow(12), guests: 2 },
      traveller,
    )
  ).result!.id as string;
  const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;

  const asked = new Promise<void>(resolve => (paymentAsked = resolve));
  expect((await request('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe(202);
  await asked;
  await app.stop();

  await open();
  const again = await signIn('traveller-health-e2e@example.com');
  const payment = (await (await request('GET', `/bookings/${bookingId}/payment`, undefined, again)).json()) as {
    status: string;
  };
  expect(payment.status).toBe('pending');
}, 30_000);
