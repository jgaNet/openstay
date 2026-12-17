import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { OutgoingEmail } from '@Contexts/Notifications/Infrastructure/SmtpNoticeService';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A refund made after the host was paid out (ADR 161, the storm host-debt): a claim decided for the traveller once the booking's payout
 * was sent is refunded from Akoste's balance, the host owes it, and their next payout is reduced by it. The application runs against a
 * fake of the provider, which keeps the payouts it was asked for, and a stand-in mailer keeps the emails sent.
 */
const PROVIDER_KEY = 'sk_test_host_debt';
const WEBHOOK_SECRET = 'whsec_test_host_debt';
const ADMIN = 'host-debt-admin-e2e@example.com';
const FROM = 'Akoste <akoste@host-debt.test>';
const sent: OutgoingEmail[] = [];

let provider: Server;
let providerUrl: string;
let counter: number;
let enabledAccounts: Set<string>;
let last: { account: string; payment: string; payout: string };
let payoutsAsked: { account: string; amount: number; reference: string }[];

beforeAll(async () => {
  counter = 0;
  enabledAccounts = new Set();
  last = { account: '', payment: '', payout: '' };
  payoutsAsked = [];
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
      if (request.url === '/refunds') {
        const refund = body as unknown as { payment: string; amount: number; reference: string };
        return send(201, {
          id: `re_${counter}`,
          payment: refund.payment,
          amount: refund.amount,
          reference: refund.reference,
          status: 'pending',
        });
      }
      if (request.url === '/payouts') {
        if (!enabledAccounts.has(body.account as string)) return send(400, { error: 'account not enabled' });
        last.payout = `po_${counter}`;
        payoutsAsked.push({ account: body.account as string, amount: body.amount, reference: body.reference });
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
    mailFrom: FROM,
    mailer: async email => {
      sent.push(email);
    },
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

/** A command answered at once (200 with its result, or a refusal with its name). */
async function act(method: string, path: string, body: unknown, token: string): Promise<Settled & { error?: string }> {
  const response = await request(method, path, body, token);
  const payload = (await response.json()) as Record<string, unknown>;
  if (response.status === 200 || response.status === 201) return { status: 'SUCCESS', result: payload };
  return { status: 'ERROR', error: payload.error as string };
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const dayFromNow = (days: number) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);
type MyPayouts = {
  items: { id: string; status: string; bookingIds: string[]; amount: number; deducted: number; currency: string }[];
  debts: {
    currency: string;
    owed: number;
    movements: { kind: string; amount: number; bookingId: string | null; payoutId: string }[];
  }[];
};
const readPayouts = async (token: string) =>
  (await (await request('GET', '/hosts/me/payouts', undefined, token)).json()) as MyPayouts;

const emailsTo = (address: string) => sent.filter(email => email.to === address);

const INSTRUCTIONS = 'The key box is left of the door, code 2468.';

/** A published listing of the host's, in UTC, with its arrival instructions. */
async function listing(host: string): Promise<string> {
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
  expect((await command('PUT', `/listings/${listingId}/time-zone`, { timeZone: 'UTC' }, host)).status).toBe('SUCCESS');
  expect(
    (await command('PUT', `/listings/${listingId}/arrival-instructions`, { instructions: INSTRUCTIONS }, host)).status,
  ).toBe('SUCCESS');
  await command('POST', `/listings/${listingId}/publish`, undefined, host);
  return listingId;
}

/** A host with an enabled payout account and a published listing in UTC; and a traveller. */
async function hostAndListing(label: string) {
  const hostEmail = `host-${label}-debt-e2e@example.com`;
  const host = await account(hostEmail, ['host']);
  const traveller = await account(`traveller-${label}-debt-e2e@example.com`, ['traveller']);
  const listingId = await listing(host);
  expect((await command('POST', '/hosts/me/payout-account', undefined, host)).status).toBe('SUCCESS');
  const providerAccount = last.account;
  enabledAccounts.add(providerAccount);
  expect(
    await webhook({
      id: `evt_debt_account_${label}`,
      type: 'account.updated',
      created: 1,
      data: { id: providerAccount, status: 'enabled' },
    }),
  ).toBe(200);
  return { host, hostEmail, traveller, listingId, providerAccount };
}

/** A stay booked and paid by card, from `checkIn`. */
async function paidStay(label: string, listingId: string, traveller: string, checkIn: string) {
  const quoteId = (
    await command('POST', '/quotes', { listingId, checkIn, checkOut: dayFromNow(4), guests: 2 }, traveller)
  ).result!.id as string;
  const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
  const { total } = (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller)).json()) as {
    total: number;
  };
  expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');
  expect(
    await webhook({
      id: `evt_debt_paid_${label}`,
      type: 'payment.succeeded',
      created: 2,
      data: { id: last.payment, amount: total, fee: 100, reference: bookingId },
    }),
  ).toBe(200);
  return { bookingId, total };
}

/** The traveller confirms the arrival once Booking has heard the stay is paid: the host's payout is released (ADR 118). */
async function confirmArrival(bookingId: string, traveller: string): Promise<void> {
  await waitFor(
    () => command('POST', `/bookings/${bookingId}/confirm-arrival`, undefined, traveller),
    settled => settled.status === 'SUCCESS',
  );
}

describe('A refund made after the payout is owed by the host, and deducted from their next payout (ADR 161)', () => {
  it('records what the host owes, deducts it from the next payout, and shows both on the payouts read', async () => {
    const { host, hostEmail, traveller, listingId, providerAccount } = await hostAndListing('claimed');
    const admin = await account(ADMIN, ['traveller']);

    // A first stay is paid, the arrival confirmed, and the host is paid out for it.
    const first = await paidStay('first', listingId, traveller, dayFromNow(0));
    await confirmArrival(first.bookingId, traveller);
    const paidOut = await waitFor(
      () => readPayouts(host),
      read => read.items.length === 1,
    );
    const firstPayout = paidOut.items[0]!;
    expect(firstPayout).toMatchObject({ bookingIds: [first.bookingId], amount: first.total - 100, deducted: 0 });
    expect(paidOut.debts).toEqual([]);
    expect(
      await webhook({
        id: 'evt_debt_payout_paid_first',
        type: 'payout.paid',
        created: 3,
        data: { id: last.payout, amount: firstPayout.amount, currency: 'EUR' },
      }),
    ).toBe(200);

    // The traveller then claims, and an administrator decides for them: the refund is owed from Akoste's balance, and the host owes it.
    const claim = await act(
      'POST',
      `/bookings/${first.bookingId}/claims`,
      { amount: 3000, description: 'The heating never worked.' },
      traveller,
    );
    expect(claim.status).toBe('SUCCESS');
    expect(
      (
        await act(
          'POST',
          `/admin/claims/${claim.result!.id as string}/decide`,
          { outcome: 'traveller', note: 'The host confirmed the heating was broken.', amount: 3000 },
          admin,
        )
      ).status,
    ).toBe('SUCCESS');
    const owing = await waitFor(
      () => readPayouts(host),
      read => read.debts.length === 1,
    );
    expect(owing.debts).toEqual([
      {
        currency: 'EUR',
        owed: 3000,
        movements: [
          expect.objectContaining({
            kind: 'incurred',
            amount: 3000,
            bookingId: first.bookingId,
            payoutId: firstPayout.id,
          }),
        ],
      },
    ]);

    // The host is told, once, why their next payouts are lower.
    await waitFor(
      async () =>
        emailsTo(hostEmail).filter(email =>
          /retenu sur vos prochains|deducted from your next/.test(email.text.split('\n')[0]),
        ),
      emails => emails.length === 1,
    );

    // The next stay's payout is reduced by what the host owes: the provider is asked for the rest.
    const second = await paidStay('second', await listing(host), traveller, dayFromNow(0));
    await confirmArrival(second.bookingId, traveller);
    const deducted = await waitFor(
      () => readPayouts(host),
      read => read.items.length === 2,
    );
    const secondPayout = deducted.items.find(payout => payout.bookingIds.includes(second.bookingId))!;
    expect(secondPayout).toMatchObject({ amount: second.total - 100 - 3000, deducted: 3000, status: 'pending' });
    expect(payoutsAsked.filter(asked => asked.reference === second.bookingId)).toEqual([
      { account: providerAccount, amount: second.total - 100 - 3000, reference: second.bookingId },
    ]);
    expect(deducted.debts).toEqual([
      {
        currency: 'EUR',
        owed: 0,
        movements: [
          expect.objectContaining({ kind: 'deducted', amount: 3000, bookingId: null, payoutId: secondPayout.id }),
          expect.objectContaining({ kind: 'incurred', amount: 3000, bookingId: first.bookingId }),
        ],
      },
    ]);

    // Nothing more is deducted from the payouts after it.
    await sleep(1500);
    expect((await readPayouts(host)).debts[0]!.owed).toBe(0);
  });
});
