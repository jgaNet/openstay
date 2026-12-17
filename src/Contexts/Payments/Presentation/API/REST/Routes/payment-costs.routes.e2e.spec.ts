import { createHmac, randomUUID } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * An administrator reads a month's payment costs (feature 83, ADR 84): what the provider took on the payments that succeeded in the month
 * and the fees it gave, borne by the host for a booking and by Akoste for a donation, and the bookings declared paid directly. The month
 * is the current one, by Akoste's clock, so the payments of this suite fall in it. The provider is a fake that takes every payment.
 */
const PROVIDER_KEY = 'sk_test_payment_costs';
const WEBHOOK_SECRET = 'whsec_payment_costs_test';
const ADMIN = 'costs-admin-e2e@example.com';
const MONTH = new Date().toISOString().slice(0, 7);
const YEAR_SECONDS = 365 * 24 * 60 * 60;

let provider: Server;
let providerUrl: string;
/** Every payment the provider was asked for, with the reference it was sent and the amount it asks. */
let asked: { id: string; reference: string; amount: number }[];

beforeAll(async () => {
  asked = [];
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) {
        response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"key"}');
        return;
      }
      const body = JSON.parse(raw) as { amount: number; reference: string };
      const id = `pay_costs_${asked.length + 1}`;
      asked.push({ id, reference: body.reference, amount: body.amount });
      response.writeHead(201, { 'content-type': 'application/json' }).end(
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
  providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>(resolve => provider.close(() => resolve()));
});

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: ADMIN,
    clockOffsetDays: 0,
    paymentTtlSeconds: YEAR_SECONDS,
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
    paymentWebhookSecret: WEBHOOK_SECRET,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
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

/** A webhook of the provider, signed as the provider signs it (request 26). */
function webhook(type: string, data: Record<string, unknown>) {
  const raw = JSON.stringify({ id: `evt_${randomUUID()}`, type, created: Math.floor(Date.now() / 1000), data });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${raw}`).digest('hex');
  return fetch(`${api}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${v1}` },
    body: raw,
  });
}

/** The provider's payment for the one thing whose reference names `key`, polled until the provider has been asked for it. */
async function providerPaymentFor(key: string): Promise<{ id: string; amount: number; reference: string }> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const found = asked.find(each => each.reference.includes(key));
    if (found) return found;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error(`The provider was never asked for ${key}`);
}

type Booking = { status: string; total: number; payment: { status: string } | null };
const readBooking = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;

type Costs = {
  month: string;
  provider: {
    payments: number;
    amount: number;
    fees: number;
    boreByHost: number;
    boreByAkoste: number;
    boreByTraveller: number;
  };
  direct: { payments: number; amount: number; fees: number };
};
const costsOf = async (query: string, token: string) =>
  request('GET', `/admin/payment-costs${query}`, undefined, token);

describe('Accounts → Payments: the administrator Accounts makes is the one Payments reads', () => {
  it('keeps the id the creation of the account answered, and reads the costs as that same account', async () => {
    // Runs first: the account is created here, so the creation answers its id.
    const accepted = await request('POST', '/accounts', {
      email: administrators.address(ADMIN),
      password: 'a-long-password',
      roles: ['traveller'],
    });
    const created = await settled(((await accepted.json()) as { operationId: string }).operationId);
    // A sign-up answers the id of the account it made, as its operation's result.
    const createdId = created.result as unknown as string;

    await administrators.listed(ADMIN);
    const login = await request('POST', '/accounts/login', { email: ADMIN, password: 'a-long-password' });
    const token = ((await login.json()) as { token: string }).token;
    const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
    expect(me.id).toBe(createdId);

    // Payments asks Accounts, by that id, whether the caller is an administrator: it is, so the figures are answered.
    expect((await costsOf(`?month=${MONTH}`, token)).status).toBe(200);
  });
});

describe('An administrator reads a month’s payment costs (feature 83)', () => {
  it('answers 401 without a sign-in, 403 to anyone who is not an administrator, and 400 without a month', async () => {
    const traveller = await account('costs-traveller-e2e@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);

    expect((await request('GET', `/admin/payment-costs?month=${MONTH}`)).status).toBe(401);
    expect((await costsOf(`?month=${MONTH}`, traveller)).status).toBe(403);
    expect((await costsOf('?month=2026-13', admin)).status).toBe(400);
    expect((await costsOf('?month=2026-1', admin)).status).toBe(400);
    expect((await costsOf('', admin)).status).toBe(400);
  });

  it('reads zeros everywhere in a month with nothing', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const res = await costsOf('?month=2001-01', admin);
    expect(res.status).toBe(200);
    expect((await res.json()) as Costs).toEqual({
      month: '2001-01',
      currency: 'EUR',
      provider: { payments: 0, amount: 0, fees: 0, boreByHost: 0, boreByAkoste: 0, boreByTraveller: 0 },
      direct: { payments: 0, amount: 0, fees: 0 },
    });
  });

  it('counts the payments that succeeded, by who bore their fee, and the bookings declared paid directly; a failed payment counts nothing', async () => {
    const host = await account('costs-host-e2e@example.com', ['host']);
    const traveller = await account('costs-guest-e2e@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);

    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A cabin for the cost figures',
          city: 'Lisbon',
          capacity: 2,
          nightlyPrice: 9000,
          cleaningFee: 1000,
          cancellationPolicy: 'flexible',
        },
        host,
      )
    ).result!.id as string;
    await command('POST', `/listings/${listingId}/publish`, undefined, host);

    const book = async (checkIn: string, checkOut: string): Promise<{ id: string; total: number }> => {
      const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, traveller)).result!
        .id as string;
      const id = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
      return { id, total: (await readBooking(id, traveller)).total };
    };

    // Declared paid directly by the host: counted as direct, with its amount, and no fee.
    const direct = await book('2027-10-02', '2027-10-04');
    expect((await command('POST', `/bookings/${direct.id}/declare-paid`, undefined, host)).status).toBe('SUCCESS');

    // Paid through the provider, with a fee of 600 that the host bears.
    const paid = await book('2027-10-10', '2027-10-12');
    expect((await command('POST', `/bookings/${paid.id}/pay`, undefined, traveller)).status).toBe('SUCCESS');
    const paidAt = await providerPaymentFor(paid.id);
    expect(
      (await webhook('payment.succeeded', { id: paidAt.id, reference: paidAt.reference, amount: paid.total, fee: 600 }))
        .status,
    ).toBe(200);

    // A payment that fails counts nothing at all.
    const failed = await book('2027-10-20', '2027-10-22');
    expect((await command('POST', `/bookings/${failed.id}/pay`, undefined, traveller)).status).toBe('SUCCESS');
    const failedAt = await providerPaymentFor(failed.id);
    expect(
      (await webhook('payment.failed', { id: failedAt.id, reference: failedAt.reference, reason: 'declined' })).status,
    ).toBe(200);

    // A donation paid through the provider, with a fee of 90 that Akoste bears.
    const given = await request('POST', '/donations', { amount: 2500, public: false, name: null }, traveller);
    const { id: donationId } = (await given.json()) as { id: string };
    const donated = await providerPaymentFor(donationId);
    expect(
      (await webhook('payment.succeeded', { id: donated.id, reference: donated.reference, amount: 2500, fee: 90 }))
        .status,
    ).toBe(200);

    const read = (await (await costsOf(`?month=${MONTH}`, admin)).json()) as Costs;
    expect(read).toEqual({
      month: MONTH,
      currency: 'EUR',
      provider: {
        payments: 2,
        amount: paid.total + 2500,
        fees: 690,
        boreByHost: 600,
        boreByAkoste: 90,
        boreByTraveller: 0,
      },
      direct: { payments: 1, amount: direct.total, fees: 0 },
    });
  });
});
