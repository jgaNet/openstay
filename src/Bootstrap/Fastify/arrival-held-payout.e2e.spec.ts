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
 * A card payment waits for the traveller's arrival (ADR 118, the storm arrival-held-payout): the host is told the payment is received,
 * the traveller gets the listing's private instructions the day before, by email and on the booking, and confirms the arrival from the
 * check-in day; the host is paid once the arrival is settled, and not while a claim opened at the arrival is undecided. The application
 * runs against a fake of the provider, and a stand-in mailer keeps the emails sent.
 */
const PROVIDER_KEY = 'sk_test_arrival';
const WEBHOOK_SECRET = 'whsec_test_arrival';
const ADMIN = 'arrival-admin-e2e@example.com';
const FROM = 'Akoste <akoste@arrival.test>';
const sent: OutgoingEmail[] = [];

let provider: Server;
let providerUrl: string;
let counter: number;
let enabledAccounts: Set<string>;
let last: { account: string; payment: string; payout: string };

beforeAll(async () => {
  counter = 0;
  enabledAccounts = new Set();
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
const readPayouts = async (token: string) =>
  (
    (await (await request('GET', '/hosts/me/payouts', undefined, token)).json()) as {
      items: { status: string; bookingIds: string[] }[];
    }
  ).items;
const emailsTo = (address: string) => sent.filter(email => email.to === address);

const INSTRUCTIONS = 'The key box is left of the door, code 2468.';

/** A host with an enabled payout account and a published listing in UTC, with its arrival instructions; and a traveller. */
async function hostAndListing(label: string) {
  const hostEmail = `host-${label}-arrival-e2e@example.com`;
  const travellerEmail = `traveller-${label}-arrival-e2e@example.com`;
  const host = await account(hostEmail, ['host']);
  const traveller = await account(travellerEmail, ['traveller']);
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
  expect((await command('POST', '/hosts/me/payout-account', undefined, host)).status).toBe('SUCCESS');
  const providerAccount = last.account;
  enabledAccounts.add(providerAccount);
  expect(
    await webhook({
      id: `evt_arrival_account_${label}`,
      type: 'account.updated',
      created: 1,
      data: { id: providerAccount, status: 'enabled' },
    }),
  ).toBe(200);
  return { host, hostEmail, traveller, travellerEmail, listingId };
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
      id: `evt_arrival_paid_${label}`,
      type: 'payment.succeeded',
      created: 2,
      data: { id: last.payment, amount: total, fee: 100, reference: bookingId },
    }),
  ).toBe(200);
  return bookingId;
}

describe('A card payment waits for the arrival (ADR 118)', () => {
  it('tells the host the payment is received, sends the instructions the day before, and pays nothing before the arrival', async () => {
    const { host, hostEmail, traveller, travellerEmail, listingId } = await hostAndListing('tomorrow');
    const stranger = await account('stranger-arrival-e2e@example.com', ['traveller']);
    const bookingId = await paidStay('tomorrow', listingId, traveller, dayFromNow(1));

    // The host is told, once, that the card payment is received, which confirms the booking (ADR 165), and that the payout
    // follows the arrival.
    await waitFor(
      async () => emailsTo(hostEmail),
      emails =>
        emails.some(email =>
          /Réservation confirmée : le séjour est payé|Booking confirmed: the stay is paid/.test(
            email.text.split('\n')[0],
          ),
        ),
    );
    // The check-in is tomorrow: the sweep sends the traveller the instructions today, by email.
    const [instructions] = await waitFor(
      async () => emailsTo(travellerEmail).filter(email => email.text.includes(INSTRUCTIONS)),
      emails => emails.length === 1,
    );
    expect(instructions.text).toContain('15:00');

    // The traveller reads them on the booking too; the arrival is not settled, and not confirmable before the check-in day.
    const read = await request('GET', `/bookings/${bookingId}/arrival-instructions`, undefined, traveller);
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({
      bookingId,
      checkIn: dayFromNow(1),
      timeZone: 'UTC',
      instructions: INSTRUCTIONS,
      arrival: null,
      confirmable: false,
    });
    expect((await request('GET', `/bookings/${bookingId}/arrival-instructions`, undefined, stranger)).status).toBe(404);
    const early = await command('POST', `/bookings/${bookingId}/confirm-arrival`, undefined, traveller);
    expect(early).toMatchObject({ status: 'ERROR', error: 'ArrivalNotYet' });

    await sleep(1500);
    expect(await readPayouts(host)).toEqual([]);
    expect(emailsTo(travellerEmail).filter(email => email.text.includes(INSTRUCTIONS))).toHaveLength(1);
  });

  it('holds the payout while a claim opened at the arrival is undecided, and pays once it is decided', async () => {
    const { host, traveller, listingId } = await hostAndListing('claimed');
    const admin = await account(ADMIN, ['traveller']);
    const bookingId = await paidStay('claimed', listingId, traveller, dayFromNow(0));

    // The traveller claims on the arrival day, then confirms the arrival: the payout is released but held by the claim.
    const claim = await waitFor(
      () =>
        act(
          'POST',
          `/bookings/${bookingId}/claims`,
          { amount: 2000, description: 'The code does not open.' },
          traveller,
        ),
      settled => settled.status === 'SUCCESS',
    );
    await waitFor(
      () => command('POST', `/bookings/${bookingId}/confirm-arrival`, undefined, traveller),
      settled => settled.status === 'SUCCESS',
    );
    const again = await command('POST', `/bookings/${bookingId}/confirm-arrival`, undefined, traveller);
    expect(again).toMatchObject({ status: 'ERROR', error: 'ArrivalAlreadySettled' });
    await sleep(1500);
    expect(await readPayouts(host)).toEqual([]);

    // An administrator decides the claim for the host: the hold is lifted, and the host is paid.
    expect(
      (
        await act(
          'POST',
          `/admin/claims/${claim.result!.id as string}/decide`,
          { outcome: 'host', note: 'The host sent a working code at once.' },
          admin,
        )
      ).status,
    ).toBe('SUCCESS');
    const payouts = await waitFor(
      () => readPayouts(host),
      listed => listed.length === 1,
    );
    expect(payouts[0]).toMatchObject({ bookingIds: [bookingId] });
  });

  it('confirms the arrival on the traveller’s approval, bound to the arrival as it stands, and only once granted', async () => {
    const { host, traveller, listingId } = await hostAndListing('approved');
    const bookingId = await paidStay('approved', listingId, traveller, dayFromNow(0));
    type Arrival = { confirmable: boolean; digest: string; arrival: { how: string } | null };
    const readArrival = async () =>
      (await (
        await request('GET', `/bookings/${bookingId}/arrival-instructions`, undefined, traveller)
      ).json()) as Arrival;
    const before = await waitFor(readArrival, arrival => arrival.confirmable);
    expect(before.digest).toMatch(/^[0-9a-f]{64}$/);

    const ask = async (digest: string) => {
      const asked = await act(
        'POST',
        '/accounts/me/approvals',
        {
          operation: 'ConfirmArrival',
          intentionId: bookingId,
          digest,
          expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        },
        traveller,
      );
      expect(asked.status).toBe('SUCCESS');
      return asked.result!.id as string;
    };
    const approval = async (id: string) =>
      (await (await request('GET', `/accounts/me/approvals/${id}`, undefined, traveller)).json()) as {
        status: string;
        error: { name: string } | string | null;
      };

    // An approval asked with another digest than the arrival's is refused once granted, and nothing is settled.
    const stale = await ask('0'.repeat(64));
    expect((await command('POST', `/accounts/me/approvals/${stale}/grant`, undefined, traveller)).status).toBe(
      'SUCCESS',
    );
    const refused = await waitFor(
      () => approval(stale),
      view => view.status === 'failed',
    );
    expect(JSON.stringify(refused.error)).toContain('ApprovalMismatch');
    expect((await readArrival()).arrival).toBeNull();

    // Granted on the page with the arrival's digest, the confirmation runs: the arrival is settled, and the host is paid.
    const granted = await ask(before.digest);
    expect((await command('POST', `/accounts/me/approvals/${granted}/grant`, undefined, traveller)).status).toBe(
      'SUCCESS',
    );
    await waitFor(
      () => approval(granted),
      view => view.status === 'executed',
    );
    expect((await readArrival()).arrival).toMatchObject({ how: 'confirmed' });
    const payouts = await waitFor(
      () => readPayouts(host),
      listed => listed.length === 1,
    );
    expect(payouts[0]).toMatchObject({ bookingIds: [bookingId] });
  });
});
