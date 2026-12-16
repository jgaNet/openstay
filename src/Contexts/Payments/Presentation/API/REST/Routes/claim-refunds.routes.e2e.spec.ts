import { createHmac, randomUUID } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { Client } from 'pg';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * The relationship Support → Payments (request 72, ADR 75): a claim decided for the traveller with an amount is refunded through the
 * provider, once. Support says the decision as ClaimRefundDecided; Payments owes the refund on the booking's payment, and the sweep asks
 * the provider for it under the booking's reference; the provider's refund webhook makes it refunded, and the claim answers it by the id
 * the opening answered. The servers are restarted on the same database with a later CLOCK_OFFSET_DAYS, once the stay took place.
 */
const ADMIN = 'claim-refunds-admin@example.com';
const PROVIDER_KEY = 'sk_test_claim_refunds';
const WEBHOOK_SECRET = 'whsec_test_claim_refunds';
const YEAR_SECONDS = 365 * 24 * 60 * 60;
const DESCRIPTION = 'The living room window was broken when we arrived.';
const ANSWER = 'We replaced the window on the second day.';
const NOTE = 'The window was broken before we arrived.';

let provider: Server;
let providerUrl: string;
let refundCalls: { payment: string; amount: number; reference: string; idempotencyKey?: string }[];

beforeAll(async () => {
  refundCalls = [];
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) {
        response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"key"}');
        return;
      }
      const body = JSON.parse(raw) as { amount: number; reference: string; payment?: string };
      if (request.url === '/refunds') {
        refundCalls.push({
          payment: body.payment as string,
          amount: body.amount,
          reference: body.reference,
          idempotencyKey: request.headers['idempotency-key'] as string | undefined,
        });
        response.writeHead(201, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            id: `re_${refundCalls.length}`,
            payment: body.payment,
            amount: body.amount,
            reference: body.reference,
            status: 'pending',
          }),
        );
        return;
      }
      response.writeHead(201, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          id: 'pay_1',
          amount: body.amount,
          reference: body.reference,
          status: 'requires_payment',
          payUrl: 'https://provider.test/pay/pay_1',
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

let databaseUrl: string;
let databaseName: string;
let app: FastifyApplication;
let api: string;

/**
 * A database of its own on the test server, which the two servers of this test share. It is made here, on the server the tests use
 * (`TEST_DATABASE_URL`, else `DATABASE_URL`), because an end-to-end test may import only Bootstrap and libraries.
 */
const serverUrl = () =>
  new URL(
    process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgresql://postgres@127.0.0.1:55432/postgres',
  );

async function createDatabase(): Promise<{ url: string; name: string }> {
  const url = serverUrl();
  const name = `akoste_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }
  url.pathname = `/${name}`;
  return { url: url.toString(), name };
}

async function dropDatabase(name: string): Promise<void> {
  const admin = new Client({ connectionString: serverUrl().toString() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  } finally {
    await admin.end();
  }
}

async function start(clockOffsetDays: number) {
  app = await createApplication({
    databaseUrl,
    clockOffsetDays,
    adminEmails: ADMIN,
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
    paymentWebhookSecret: WEBHOOK_SECRET,
    paymentTtlSeconds: YEAR_SECONDS,
    jobsIntervalSeconds: 1,
  });
  administrators = administratorSignUp(databaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
}
beforeAll(async () => {
  ({ url: databaseUrl, name: databaseName } = await createDatabase());
});
afterEach(() => app.stop());
afterAll(() => dropDatabase(databaseName));

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: { id: string }; error?: string };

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

/** A command of Support answered at once, as request 1 says: 200 with its result, or a refusal named by its rule. */
async function act(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const response = await request(method, path, body, token);
  const payload = (await response.json()) as Record<string, unknown>;
  if (response.status === 200) return { status: 'SUCCESS', result: payload as { id: string } };
  return { status: 'ERROR', error: payload.error as string };
}

type Person = { token: string; id: string };

async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

/** The Akoste day `days` after the machine's today, as the server reads days (UTC). */
function day(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function listing(token: string): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      token,
    )
  ).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

async function book(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, token)).result!.id;
  const accepted = await request('POST', '/bookings', { quoteId }, token);
  expect(accepted.status).toBe(202);
  return (await settled(((await accepted.json()) as { operationId: string }).operationId, token)).result!.id;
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

type Booking = { total: number; payment: { status: string } | null };
const readBooking = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;

type Claim = { id: string; refund: { amount: number; status: string } | null };
const readClaim = async (claimId: string, token: string): Promise<Claim> =>
  (await (await request('GET', `/claims/${claimId}`, undefined, token)).json()) as Claim;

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

describe('Support → Payments', () => {
  it('a claim decided for the traveller with an amount is refunded once through the provider, and the claim shows the refund by its id', async () => {
    await start(0);
    const host = await account('claim-refunds-host@example.com', ['host']);
    const traveller = await account('claim-refunds-traveller@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token), day(1), day(3));
    const booked = await readBooking(bookingId, traveller.token);

    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller.token)).status).toBe('SUCCESS');
    expect(
      await webhook({
        id: 'evt_claim_refund_pay_1_succeeded',
        type: 'payment.succeeded',
        created: 1,
        data: { id: 'pay_1', amount: booked.total, reference: bookingId, status: 'succeeded', fee: 360 },
      }),
    ).toBe(200);
    await waitFor(
      () => readBooking(bookingId, traveller.token),
      read => read.payment?.status === 'paid',
    );

    // The stay took place: the traveller opens a claim, the host answers, and the administrator decides it for the traveller.
    await app.stop();
    await start(4);
    const opened = await act(
      'POST',
      `/bookings/${bookingId}/claims`,
      { amount: 300, description: DESCRIPTION },
      traveller.token,
    );
    expect(opened.status).toBe('SUCCESS');
    const claimId = opened.result!.id;
    expect((await act('POST', `/claims/${claimId}/answer`, { text: ANSWER }, host.token)).status).toBe('SUCCESS');
    expect(
      (
        await act(
          'POST',
          `/admin/claims/${claimId}/decide`,
          { outcome: 'traveller', note: NOTE, amount: 200 },
          admin.token,
        )
      ).status,
    ).toBe('SUCCESS');

    // Payments owes the refund the decision carries and asks the provider for it, under the booking's reference, for the amount decided.
    await waitFor(
      () => readClaim(claimId, traveller.token),
      read => read.refund?.status === 'pending',
    );
    expect(refundCalls).toEqual([expect.objectContaining({ payment: 'pay_1', amount: 200, reference: bookingId })]);

    expect(
      await webhook({
        id: 'evt_claim_refund_re_1_succeeded',
        type: 'refund.succeeded',
        created: 2,
        data: { id: 're_1', payment: 'pay_1', amount: 200, reference: bookingId, status: 'succeeded' },
      }),
    ).toBe(200);
    const refunded = await waitFor(
      () => readClaim(claimId, traveller.token),
      read => read.refund?.status === 'refunded',
    );
    expect(refunded.refund).toEqual({ amount: 200, currency: 'EUR', status: 'refunded' });

    // The refund is one of the booking's refunds, by the administrator who decided, with the note as its reason; asked once.
    const refunds = (await (
      await request('GET', `/bookings/${bookingId}/refunds`, undefined, traveller.token)
    ).json()) as { amount: number; reason: string; by: string; status: string }[];
    expect(refunds).toEqual([expect.objectContaining({ amount: 200, reason: NOTE, by: admin.id, status: 'refunded' })]);
    expect(refundCalls).toHaveLength(1);
  });
});
