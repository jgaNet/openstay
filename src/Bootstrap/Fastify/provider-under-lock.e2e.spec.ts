import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/**
 * A request to the payment provider holds every write while it waits (finding F08 of the production hardening audit,
 * docs/adr/0198): paying for a booking asks the provider inside the command's transaction, under the database's write lock, so a
 * command about another listing, of another host, waits for the provider's answer. The application runs against a fake provider
 * that answers a payment slowly. The test states what should hold and is marked `failing`, because it does not hold today: Jest
 * passes it while it fails, and fails it the day it holds — the change that asks the provider outside the transaction then turns it
 * into an ordinary test.
 */
const PROVIDER_KEY = 'sk_test_under_lock';
const WEBHOOK_SECRET = 'whsec_test_under_lock';
const ADMIN = 'under-lock-admin-e2e@example.com';
/** How long the fake provider takes to answer a payment. */
const SLOW_PAYMENT_MS = 2000;
/** How long a command about another listing may take while the provider is slow: far below the provider's delay. */
const INDEPENDENT_COMMAND_MS = 500;

let administrators: ReturnType<typeof administratorSignUp>;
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

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  const databaseUrl = await createEphemeralUrl();
  app = await createApplication({
    databaseUrl,
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
    paymentWebhookSecret: WEBHOOK_SECRET,
    adminEmails: ADMIN,
    mailFrom: 'Akoste <akoste@under-lock.test>',
    mailer: async () => undefined,
  });
  administrators = administratorSignUp(databaseUrl, ADMIN);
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

async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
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

async function publishedListing(host: string): Promise<string> {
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
  return listingId;
}

/** How long the command about the other listing took, measured once, while the provider answered the payment. */
let waited = Number.NaN;

it('pays for a booking while another host changes another listing, and both succeed', async () => {
  const host = await account('host-under-lock-e2e@example.com', ['host']);
  const otherHost = await account('other-host-under-lock-e2e@example.com', ['host']);
  const traveller = await account('traveller-under-lock-e2e@example.com', ['traveller']);
  const listingId = await publishedListing(host);
  const otherListingId = await publishedListing(otherHost);
  expect((await command('POST', '/hosts/me/payout-account', undefined, host)).status).toBe('SUCCESS');
  expect(
    await webhook({
      id: 'evt_under_lock_account',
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
  const paying = command('POST', `/bookings/${bookingId}/pay`, undefined, traveller);
  await asked;

  const started = Date.now();
  const other = await command('PUT', `/listings/${otherListingId}/time-zone`, { timeZone: 'UTC' }, otherHost);
  waited = Date.now() - started;

  expect(other.status).toBe('SUCCESS');
  expect((await paying).status).toBe('SUCCESS');
}, 30_000);

it.failing('answers the command about the other listing without waiting for the provider', () => {
  expect(Number.isFinite(waited)).toBe(true);
  expect(waited).toBeLessThan(INDEPENDENT_COMMAND_MS);
});
