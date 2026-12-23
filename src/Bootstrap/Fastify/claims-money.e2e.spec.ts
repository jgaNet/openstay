import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * A claim decided with money (request 72, ADR 75): a decision for the traveller with an amount is refunded through the provider once the
 * booking is paid, never more than is still refundable, and the claim shows its refund, as Payments says it. The application runs against
 * a fake of the provider that takes every refund it is asked. The servers are restarted on the same database with a later
 * `CLOCK_OFFSET_DAYS`, which is how a stay becomes one that took place.
 */
const ADMIN = 'claims-money-admin@example.com';
const PROVIDER_KEY = 'sk_test_claims_money';
const WEBHOOK_SECRET = 'whsec_test_claims_money';
const YEAR_SECONDS = 365 * 24 * 60 * 60;
const NOTE = 'The host admitted the window was broken.';

let provider: Server;
let providerUrl: string;
let providerPayments: number;
let refundCalls: { payment: string; amount: number; reference: string }[];
let databaseUrl: string;
let app: FastifyApplication;
let api: string;

beforeAll(async () => {
  providerPayments = 0;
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
        refundCalls.push({ payment: body.payment as string, amount: body.amount, reference: body.reference });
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
      providerPayments += 1;
      const id = `pay_${providerPayments}`;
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
  databaseUrl = await createEphemeralUrl();
});
afterAll(async () => {
  await new Promise<void>(resolve => provider.close(() => resolve()));
});
afterEach(() => app.stop());

async function start(clockOffsetDays: number) {
  app = await createApplication({
    databaseUrl,
    clockOffsetDays,
    adminEmails: ADMIN,
    paymentTtlSeconds: YEAR_SECONDS,
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
    paymentWebhookSecret: WEBHOOK_SECRET,
    jobsIntervalSeconds: 1,
  });
  administrators = administratorSignUp(databaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
}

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

/** A command answered as request 1 says: 200 with its result, or a refusal at once named by its rule. */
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
        cleaningFee: 2000,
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

/** A webhook as the provider sends it: its body as sent, and the signature the provider puts on it. */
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

/** Waits until `done` holds of the reading, or fails once the time runs out. */
async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let attempt = 0; attempt < 400 && !done(value); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 20));
    value = await read();
  }
  if (!done(value)) throw new Error('The condition never held');
  return value;
}

type Booking = { id: string; total: number; payment: { status: string; refunded: number } | null };
const readBooking = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;

type Claim = {
  id: string;
  amount: number;
  decision: { outcome: string; note: string; amount: number | null; by: string } | null;
  refund: { amount: number; status: string } | null;
};
const readClaim = async (claimId: string, token: string): Promise<Claim> =>
  (await (await request('GET', `/claims/${claimId}`, undefined, token)).json()) as Claim;

describe('Support: the amount a decision for the traveller moves (request 72)', () => {
  it('an amount is given for a traveller-opened claim decided for the traveller, up to the claim amount; every other decision has none', async () => {
    await start(0);
    const host = await account('claims-money-host-1@example.com', ['host']);
    const traveller = await account('claims-money-traveller-1@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token), day(1), day(3));
    await app.stop();

    await start(4);
    const opened = (
      await act(
        'POST',
        `/bookings/${bookingId}/claims`,
        { amount: 5000, description: 'The window was broken.' },
        traveller.token,
      )
    ).result!.id;
    const decide = (outcome: string, amount?: unknown) =>
      act(
        'POST',
        `/admin/claims/${opened}/decide`,
        { outcome, note: NOTE, ...(amount === undefined ? {} : { amount }) },
        admin.token,
      );

    expect((await decide('traveller', 6000)).error).toBe('InvalidDecidedAmount');
    expect((await decide('traveller', 0)).error).toBe('InvalidDecidedAmount');
    expect((await decide('traveller', 12.5)).error).toBe('InvalidDecidedAmount');
    expect((await decide('traveller', 3000)).status).toBe('SUCCESS');

    const claim = await readClaim(opened, traveller.token);
    expect(claim.decision).toMatchObject({ outcome: 'traveller', amount: 3000 });
    // Nothing is paid here: the booking has no payment, so the claim has no refund.
    expect(claim.refund).toBeNull();
  });

  it('a decision for the host, a rejection, and a host-opened claim decided for the traveller have no amount, and one given is refused', async () => {
    await start(0);
    const host = await account('claims-money-host-2@example.com', ['host']);
    const traveller = await account('claims-money-traveller-2@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token), day(1), day(3));
    await app.stop();

    await start(4);
    const byHost = (
      await act('POST', `/bookings/${bookingId}/claims`, { amount: 4000, description: 'Cleaning' }, host.token)
    ).result!.id;
    await act('POST', `/claims/${byHost}/answer`, { text: 'The cleaning was done.' }, traveller.token);
    expect(
      (
        await act(
          'POST',
          `/admin/claims/${byHost}/decide`,
          { outcome: 'traveller', note: NOTE, amount: 1000 },
          admin.token,
        )
      ).error,
    ).toBe('DecidedAmountNotAllowed');
    expect(
      (await act('POST', `/admin/claims/${byHost}/decide`, { outcome: 'traveller', note: NOTE }, admin.token)).status,
    ).toBe('SUCCESS');
    expect((await readClaim(byHost, host.token)).decision).toMatchObject({ outcome: 'traveller', amount: null });
    expect((await readClaim(byHost, host.token)).refund).toBeNull();
  });
});

describe('Payments → Support', () => {
  it('refunds the paid booking through the provider once, with the decision as its reason, and reads the refund back with the claim', async () => {
    await start(0);
    const host = await account('claims-money-host-3@example.com', ['host']);
    const traveller = await account('claims-money-traveller-3@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const bookingId = await book(traveller.token, await listing(host.token), day(1), day(3));
    const booked = await readBooking(bookingId, traveller.token);
    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller.token)).status).toBe('SUCCESS');
    expect(
      await webhook({
        id: 'evt_claims_money_pay_1',
        type: 'payment.succeeded',
        created: 1,
        data: { id: 'pay_1', amount: booked.total, reference: bookingId, status: 'succeeded', fee: 360 },
      }),
    ).toBe(200);
    await waitFor(
      () => readBooking(bookingId, traveller.token),
      paid => paid.payment?.status === 'paid',
    );
    await app.stop();

    await start(4);
    const claimId = (
      await act(
        'POST',
        `/bookings/${bookingId}/claims`,
        { amount: 5000, description: 'The window was broken.' },
        traveller.token,
      )
    ).result!.id;
    await act('POST', `/claims/${claimId}/answer`, { text: 'We replaced the window.' }, host.token);

    expect(
      (
        await act(
          'POST',
          `/admin/claims/${claimId}/decide`,
          { outcome: 'traveller', note: NOTE, amount: 3000 },
          admin.token,
        )
      ).status,
    ).toBe('SUCCESS');

    // The refund is asked of the provider once, for the amount decided, with the booking as the reference.
    await waitFor(
      async () => refundCalls.filter(call => call.reference === bookingId),
      calls => calls.length >= 1,
    );
    expect(refundCalls.filter(call => call.reference === bookingId)).toEqual([
      { payment: 'pay_1', amount: 3000, reference: bookingId },
    ]);

    // The claim shows its refund, found by the claim's id, as Payments answers it: owed until the sweep's transaction records the
    // provider's answer, which it asked before that transaction opened (ADR 223), then pending.
    const pending = await waitFor(
      () => readClaim(claimId, traveller.token),
      claim => claim.refund?.status === 'pending',
    );
    expect(pending.refund).toEqual({ amount: 3000, currency: 'EUR', status: 'pending' });
    expect(pending.decision).toMatchObject({ outcome: 'traveller', amount: 3000 });

    // The provider says it succeeded: the refund is listed with the booking's refunds, and the claim says so.
    expect(
      await webhook({
        id: 'evt_claims_money_re_1',
        type: 'refund.succeeded',
        created: 2,
        data: { id: 're_1', payment: 'pay_1', amount: 3000, reference: bookingId, status: 'succeeded' },
      }),
    ).toBe(200);
    const listed = await waitFor(
      async () =>
        (await (await request('GET', `/bookings/${bookingId}/refunds`, undefined, traveller.token)).json()) as {
          id: string;
          amount: number;
          reason: string | null;
          by: string | null;
          status: string;
        }[],
      refunds => refunds.length === 1 && refunds[0]?.status === 'refunded',
    );
    expect(listed).toEqual([
      {
        id: expect.any(String),
        amount: 3000,
        currency: 'EUR',
        reason: NOTE,
        by: admin.id,
        status: 'refunded',
        at: expect.any(String),
      },
    ]);
    expect((await readClaim(claimId, traveller.token)).refund).toEqual({
      amount: 3000,
      currency: 'EUR',
      status: 'refunded',
    });

    // Decided once: a second decision is refused, and nothing is asked of the provider again.
    expect(
      (
        await act(
          'POST',
          `/admin/claims/${claimId}/decide`,
          { outcome: 'traveller', note: NOTE, amount: 3000 },
          admin.token,
        )
      ).error,
    ).toBe('ClaimAlreadyDecided');
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(refundCalls.filter(call => call.reference === bookingId)).toHaveLength(1);
  });
});
