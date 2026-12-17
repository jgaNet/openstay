import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * An administrator pauses every payout and resumes them (feature 100, ADR 98): while paused the sweep sends nothing to the provider, a
 * payout sent before goes on, and after the resume what came due is paid once. Each pause and resume is an entry of the audit log.
 */
const PROVIDER_KEY = 'sk_test_payout_pause';
const WEBHOOK_SECRET = 'whsec_test_payout_pause';
const ADMIN = 'payout-pause-admin@example.com';

let provider: Server;
let providerUrl: string;
let counter: number;
let enabledAccounts: Set<string>;
/** The ids the fake gave last, so that a test names the provider's objects it was answered with. */
let last: { account: string; payment: string; payout: string };
let payoutCalls: { account: string; amount: number; reference: string; idempotencyKey: string }[];

beforeAll(async () => {
  counter = 0;
  enabledAccounts = new Set();
  payoutCalls = [];
  last = { account: '', payment: '', payout: '' };
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const send = (status: number, body: unknown) =>
        response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) return send(401, { error: 'key' });

      const body = JSON.parse(raw) as { amount: number; reference: string; account?: string };
      counter += 1;
      if (request.url === '/accounts') {
        last.account = `acct_${counter}`;
        return send(201, {
          id: last.account,
          status: 'pending',
          onboardingUrl: `https://provider.test/onboard/acct_${counter}`,
        });
      }
      if (request.url === '/payouts') {
        const idempotencyKey = String(request.headers['idempotency-key']);
        payoutCalls.push({
          account: body.account as string,
          amount: body.amount,
          reference: body.reference,
          idempotencyKey,
        });
        if (!enabledAccounts.has(body.account as string)) return send(400, { error: 'account not enabled' });
        last.payout = `po_${counter}`;
        return send(201, {
          id: last.payout,
          account: body.account,
          amount: body.amount,
          reference: body.reference,
          status: 'pending',
        });
      }
      last.payment = `pay_${counter}`;
      return send(201, {
        id: last.payment,
        amount: body.amount,
        reference: body.reference,
        status: 'requires_payment',
        payUrl: `https://provider.test/pay/pay_${counter}`,
      });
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
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
    paymentWebhookSecret: WEBHOOK_SECRET,
    jobsIntervalSeconds: 1,
    adminEmails: ADMIN,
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

type Payout = { id: string; bookingIds: string[]; amount: number; status: string; at: string };
const readPayouts = async (token: string): Promise<{ status: number; body: Payout[] | { message: string } }> => {
  const response = await request('GET', '/hosts/me/payouts', undefined, token);
  const body = (await response.json()) as { items: Payout[] } | { message: string };
  return { status: response.status, body: 'items' in body ? body.items : body };
};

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

/** The traveller confirms the arrival once Booking has heard the stay is paid: the host's payout is released (ADR 118). */
async function confirmArrival(bookingId: string, traveller: string): Promise<void> {
  const confirmed = await waitFor(
    () => command('POST', `/bookings/${bookingId}/confirm-arrival`, undefined, traveller),
    settled => settled.status === 'SUCCESS',
  );
  expect(confirmed.status).toBe('SUCCESS');
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const readBooking = async (bookingId: string, token: string) =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as {
    total: number;
    payment: { status: string } | null;
  };

let eventSeq = 0;
const accountUpdated = (tag: string, providerAccount: string, status: 'enabled' | 'disabled') => {
  eventSeq += 1;
  return webhook({
    id: `evt_account_${tag}_${eventSeq}`,
    type: 'account.updated',
    created: 100 + eventSeq,
    data: { id: providerAccount, status },
  });
};
const payoutEvent = (
  type: 'payout.paid' | 'payout.failed',
  providerPayoutId: string,
  providerAccount: string,
  amount: number,
  bookingId: string,
) => {
  eventSeq += 1;
  return webhook({
    id: `evt_${type}_${eventSeq}`,
    type,
    created: 100 + eventSeq,
    data: {
      id: providerPayoutId,
      account: providerAccount,
      amount,
      reference: bookingId,
      status: type === 'payout.paid' ? 'paid' : 'failed',
    },
  });
};

/**
 * A stay that has begun today (UTC), paid in full, whose host has opened an account the provider has not enabled yet. What the host
 * is owed is the total less the provider's fee: `net`.
 */
async function paidStay(
  tag: string,
): Promise<{ host: string; bookingId: string; providerAccount: string; net: number }> {
  const host = await account(`host-${tag}-e2e@example.com`, ['host']);
  const traveller = await account(`traveller-${tag}-e2e@example.com`, ['traveller']);
  const listingId = (
    await command(
      'POST',
      '/listings',
      {
        title: `A flat for ${tag}`,
        city: 'Porto',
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
  const providerAccount = last.account;

  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
  const quoteId = (
    await command('POST', '/quotes', { listingId, checkIn: today, checkOut: tomorrow, guests: 2 }, traveller)
  ).result!.id as string;
  const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
  const { total } = await readBooking(bookingId, traveller);
  expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');

  const fee = 1000;
  expect(
    await webhook({
      id: `evt_payment_succeeded_${tag}`,
      type: 'payment.succeeded',
      created: 1,
      data: { id: last.payment, amount: total, fee, reference: bookingId },
    }),
  ).toBe(200);
  await confirmArrival(bookingId, traveller);
  return { host, bookingId, providerAccount, net: total - fee };
}

const asked = (bookingId: string) =>
  payoutCalls.filter(call => call.reference === bookingId).map(call => call.idempotencyKey);

type Status = { paused: boolean; since: string | null; reason: string | null };

describe('An administrator pauses the payouts', () => {
  it('stops every payout while paused, goes on with what was sent, and pays what came due once after the resume', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const visitor = await account('payout-pause-visitor@example.com', ['traveller']);

    // Who: anyone but an administrator is refused at once.
    expect((await request('POST', '/admin/payouts/pause', { reason: 'incident' }, visitor)).status).toBe(403);
    expect((await request('POST', '/admin/payouts/resume', undefined, visitor)).status).toBe(403);
    expect((await request('GET', '/admin/payouts/status', undefined, visitor)).status).toBe(403);
    expect((await request('POST', '/admin/payouts/pause', { reason: 'incident' })).status).toBe(401);

    // Not paused: the status says so, and resuming is refused.
    expect(await (await request('GET', '/admin/payouts/status', undefined, admin)).json()).toEqual({
      paused: false,
      since: null,
      reason: null,
    });
    const early = await request('POST', '/admin/payouts/resume', undefined, admin);
    expect(early.status).toBe(422);
    expect(await early.json()).toMatchObject({ error: 'PayoutsNotPaused' });

    // The reason is 1 to 500 characters: the domain refuses anything else, the transport a body of another shape.
    const empty = await request('POST', '/admin/payouts/pause', { reason: '' }, admin);
    expect(empty.status).toBe(422);
    expect(await empty.json()).toMatchObject({ error: 'InvalidPauseReason' });
    expect((await request('POST', '/admin/payouts/pause', { reason: 'x'.repeat(501) }, admin)).status).toBe(422);
    expect((await request('POST', '/admin/payouts/pause', {}, admin)).status).toBe(400);

    // A stay is owed, a payout goes out before the pause.
    const sent = await paidStay('pause-sent');
    enabledAccounts.add(sent.providerAccount);
    expect(await accountUpdated('pause-sent', sent.providerAccount, 'enabled')).toBe(200);
    await waitFor(
      () => readPayouts(sent.host),
      listed => Array.isArray(listed.body) && listed.body.length === 1,
    );
    const sentPayout = last.payout;

    // Another stay is owed, and the payouts are paused.
    const held = await paidStay('pause-held');
    const paused = await request('POST', '/admin/payouts/pause', { reason: 'wrong accounts' }, admin);
    expect(paused.status).toBe(200);
    expect((await request('POST', '/admin/payouts/pause', { reason: 'again' }, admin)).status).toBe(422);
    const status = (await (await request('GET', '/admin/payouts/status', undefined, admin)).json()) as Status;
    expect(status).toMatchObject({ paused: true, reason: 'wrong accounts' });
    expect(typeof status.since).toBe('string');

    enabledAccounts.add(held.providerAccount);
    expect(await accountUpdated('pause-held', held.providerAccount, 'enabled')).toBe(200);
    await sleep(2500);
    expect(asked(held.bookingId)).toEqual([]);
    expect(await readPayouts(held.host)).toEqual({ status: 200, body: [] });

    // A payout sent before the pause goes on.
    expect(await payoutEvent('payout.paid', sentPayout, sent.providerAccount, sent.net, sent.bookingId)).toBe(200);
    await waitFor(
      () => readPayouts(sent.host),
      listed => Array.isArray(listed.body) && listed.body[0]?.status === 'paid',
    );

    // The payouts resume: what came due is paid, once.
    expect((await request('POST', '/admin/payouts/resume', undefined, admin)).status).toBe(200);
    expect(await (await request('GET', '/admin/payouts/status', undefined, admin)).json()).toEqual({
      paused: false,
      since: null,
      reason: null,
    });
    await waitFor(
      () => readPayouts(held.host),
      listed => Array.isArray(listed.body) && listed.body.length === 1,
    );
    await sleep(1500);
    expect(asked(held.bookingId)).toEqual([`payout:${held.bookingId}:1`]);
    expect(asked(sent.bookingId)).toEqual([`payout:${sent.bookingId}:1`]);

    // Each pause and each resume is an entry of the audit log, oldest first.
    const audit = (await (await request('GET', '/admin/audit?subjectId=payouts', undefined, admin)).json()) as {
      action: string;
      subjectId: string;
      note: string | null;
    }[];
    expect(audit.map(entry => [entry.action, entry.subjectId, entry.note])).toEqual([
      ['payouts-paused', 'payouts', 'wrong accounts'],
      ['payouts-resumed', 'payouts', null],
    ]);
  });
});

describe('Accounts → Payments (Administrators)', () => {
  it('lets an account whose email is in ADMIN_EMAILS pause and resume, and refuses any other with 403', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const other = await account('payout-pause-other@example.com', ['host']);

    expect((await request('POST', '/admin/payouts/pause', { reason: 'who' }, other)).status).toBe(403);
    expect((await request('POST', '/admin/payouts/pause', { reason: 'who' }, admin)).status).toBe(200);
    expect((await request('POST', '/admin/payouts/resume', undefined, other)).status).toBe(403);
    expect((await request('POST', '/admin/payouts/resume', undefined, admin)).status).toBe(200);
  });
});

describe('Payments → Backoffice', () => {
  it('writes one audit entry for a pause, with the reason, and one for the resume, found at subject payouts', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const read = async () =>
      (await (await request('GET', '/admin/audit?subjectId=payouts', undefined, admin)).json()) as {
        id: string;
        action: string;
        adminId: string;
        note: string | null;
      }[];
    const before = (await read()).length;

    expect((await request('POST', '/admin/payouts/pause', { reason: 'fraud under way' }, admin)).status).toBe(200);
    const paused = await waitFor(read, entries => entries.length === before + 1);
    expect(paused[before]).toMatchObject({ action: 'payouts-paused', note: 'fraud under way' });

    expect((await request('POST', '/admin/payouts/resume', undefined, admin)).status).toBe(200);
    const resumed = await waitFor(read, entries => entries.length === before + 2);
    expect(resumed[before + 1]).toMatchObject({ action: 'payouts-resumed', note: null });
    expect(resumed[before + 1].adminId).toBe(paused[before].adminId);
  });
});
