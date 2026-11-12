import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The relationships between Sustainability and Payments for a donation (feature 80), over HTTP, against a fake of the provider (ADR 32).
 * A donation Sustainability answers by its id opens a payment at Payments, asked of the provider once under `donation:<id>`; the
 * provider's webhooks then say that payment is paid, with its fee, or failed, and the donation the id names shows it.
 */
const PROVIDER_KEY = 'sk_test_donations';
const WEBHOOK_SECRET = 'whsec_test_donations';

let provider: Server;
let providerUrl: string;
let providerCalls: { idempotencyKey?: string; amount: number; reference: string }[];
let paymentsByKey: Map<string, Record<string, unknown>>;

beforeAll(async () => {
  paymentsByKey = new Map();
  providerCalls = [];
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) {
        response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"key"}');
        return;
      }
      const { amount, reference } = JSON.parse(raw) as { amount: number; reference: string };
      const idempotencyKey = request.headers['idempotency-key'] as string | undefined;
      providerCalls.push({ idempotencyKey, amount, reference });
      const key = idempotencyKey ?? reference;
      if (!paymentsByKey.has(key)) {
        const id = `pay_don_${paymentsByKey.size + 1}`;
        paymentsByKey.set(key, {
          id,
          amount,
          reference,
          status: 'requires_payment',
          payUrl: `https://provider.test/pay/${id}`,
        });
      }
      response.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify(paymentsByKey.get(key)));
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

type Donation = {
  id: string;
  amount: number;
  bookingId: string | null;
  public: boolean;
  name: string | null;
  status: 'pending' | 'paid' | 'failed';
  payUrl: string | null;
  fee: number;
};

async function readDonation(id: string, token: string): Promise<Donation> {
  return (await (await request('GET', `/donations/${id}`, undefined, token)).json()) as Donation;
}

/** Polls until `done` holds: the donation's payment is opened by a reaction, which runs after the command answered. */
async function until<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let attempt = 0; attempt < 400 && !done(value); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 5));
    value = await read();
  }
  return value;
}

describe('Sustainability → Payments', () => {
  it('opens the payment of the donation Sustainability answered by its id, asked of the provider once under that donation', async () => {
    const donor = await account('donor-rel-1@example.com', ['traveller']);
    const pledged = await command('POST', '/donations', { amount: 1500 }, donor);
    expect(pledged.status).toBe('SUCCESS');
    const donationId = pledged.result!.id as string;

    await until(
      async () => providerCalls.filter(call => call.reference === `donation:${donationId}`),
      calls => calls.length > 0,
    );
    const asked = providerCalls.filter(call => call.reference === `donation:${donationId}`);
    expect(asked).toEqual([
      { idempotencyKey: `donation-payment:${donationId}`, amount: 1500, reference: `donation:${donationId}` },
    ]);

    const shown = await until(
      () => readDonation(donationId, donor),
      donation => donation.payUrl !== null,
    );
    expect(shown).toMatchObject({ id: donationId, amount: 1500, status: 'pending', bookingId: null, fee: 0 });
    expect(shown.payUrl).toMatch(/^https:\/\/provider\.test\/pay\/pay_don_/);
  });
});

describe('Payments → Sustainability', () => {
  it('shows a donation paid with the provider fee when the provider says so, once, and failed when it says that', async () => {
    const donor = await account('donor-rel-2@example.com', ['traveller']);
    const paidOne = (await command('POST', '/donations', { amount: 2000, public: true, name: 'Ada' }, donor)).result!
      .id as string;
    const failedOne = (await command('POST', '/donations', { amount: 300 }, donor)).result!.id as string;

    const paymentOf = async (donationId: string) =>
      (await until(
        async () => paymentsByKey.get(`donation-payment:${donationId}`),
        value => value !== undefined,
      )) as { id: string; amount: number };
    const payment = await paymentOf(paidOne);
    const other = await paymentOf(failedOne);

    const success = {
      id: 'evt_don_paid',
      type: 'payment.succeeded',
      created: 1,
      data: { id: payment.id, amount: payment.amount, reference: `donation:${paidOne}`, status: 'succeeded', fee: 60 },
    };
    expect(await webhook(success)).toBe(200);
    expect(await webhook(success)).toBe(200);
    const paid = await until(
      () => readDonation(paidOne, donor),
      donation => donation.status === 'paid',
    );
    expect(paid).toMatchObject({ status: 'paid', fee: 60, public: true, name: 'Ada', bookingId: null });

    expect(
      await webhook({
        id: 'evt_don_failed',
        type: 'payment.failed',
        created: 2,
        data: { id: other.id, amount: other.amount, reference: `donation:${failedOne}`, reason: 'card_declined' },
      }),
    ).toBe(200);
    const failed = await until(
      () => readDonation(failedOne, donor),
      donation => donation.status === 'failed',
    );
    expect(failed).toMatchObject({ status: 'failed', fee: 0 });
  });
});
