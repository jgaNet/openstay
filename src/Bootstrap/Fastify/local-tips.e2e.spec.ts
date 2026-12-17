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
 * The host's local tips (the storm local-tips): written by the host side on the listing, private as the arrival instructions — never in
 * a public read nor in the search — and read by the traveller of a paid booking with the arrival instructions, under the same rule, from
 * the day before the arrival. The application runs against a fake of the provider, as the arrival-held-payout suite does.
 */
const PROVIDER_KEY = 'sk_test_tips';
const WEBHOOK_SECRET = 'whsec_test_tips';
const ADMIN = 'tips-admin-e2e@example.com';
const FROM = 'Akoste <akoste@tips.test>';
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

const dayFromNow = (days: number) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);

const INSTRUCTIONS = 'The key box is left of the door, code 2468.';
const TIPS = 'Bakery on the square from 7am; bus 2 to the beach stops 200 m away; the market is on Saturday.';

/** A host with an enabled payout account and a published listing in UTC, with its arrival instructions and local tips; a traveller. */
async function hostAndListing(label: string) {
  const host = await account(`host-${label}-tips-e2e@example.com`, ['host']);
  const traveller = await account(`traveller-${label}-tips-e2e@example.com`, ['traveller']);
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
  expect((await command('PUT', `/listings/${listingId}/local-tips`, { tips: `  ${TIPS}  ` }, host)).status).toBe(
    'SUCCESS',
  );
  await command('POST', `/listings/${listingId}/publish`, undefined, host);
  expect((await command('POST', '/hosts/me/payout-account', undefined, host)).status).toBe('SUCCESS');
  const providerAccount = last.account;
  enabledAccounts.add(providerAccount);
  expect(
    await webhook({
      id: `evt_tips_account_${label}`,
      type: 'account.updated',
      created: 1,
      data: { id: providerAccount, status: 'enabled' },
    }),
  ).toBe(200);
  return { host, traveller, listingId };
}

/** A stay booked from `checkIn` to `checkOut`, paid by card. */
async function paidStay(label: string, listingId: string, traveller: string, checkIn: string, checkOut: string) {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, traveller)).result!
    .id as string;
  const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
  const { total } = (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller)).json()) as {
    total: number;
  };
  expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');
  expect(
    await webhook({
      id: `evt_tips_paid_${label}`,
      type: 'payment.succeeded',
      created: 2,
      data: { id: last.payment, amount: total, fee: 100, reference: bookingId },
    }),
  ).toBe(200);
  return bookingId;
}

type Arrival = { status?: number; instructions?: string | null; localTips?: string | null; error?: string };
const readArrival = async (bookingId: string, token: string): Promise<Arrival> => {
  const response = await request('GET', `/bookings/${bookingId}/arrival-instructions`, undefined, token);
  return { status: response.status, ...((await response.json()) as Arrival) };
};

describe('PUT /v1/listings/{id}/local-tips, private to the host side and the paid stays (the storm local-tips)', () => {
  it('shows the tips to the host side’s own read only: never in the public read nor in the search', async () => {
    const { host, traveller, listingId } = await hostAndListing('private');

    const own = (await (await request('GET', `/listings/${listingId}`, undefined, host)).json()) as Arrival;
    expect(own.localTips).toBe(TIPS);

    for (const token of [undefined, traveller]) {
      const read = await request('GET', `/listings/${listingId}`, undefined, token);
      expect(read.status).toBe(200);
      const body = (await read.json()) as Arrival;
      expect(body.localTips).toBeNull();
      expect(JSON.stringify(body)).not.toContain(TIPS);
    }
    const found = await (await request('GET', '/listings?city=Lisbon')).text();
    expect(found).toContain(listingId);
    expect(found).not.toContain(TIPS);
  });

  it('refuses InvalidLocalTips for an empty or too long text, 400 for a body of another shape, and anyone but the host side', async () => {
    const { host, traveller, listingId } = await hostAndListing('refused');

    for (const tips of ['   ', 'x'.repeat(4001)]) {
      expect(await command('PUT', `/listings/${listingId}/local-tips`, { tips }, host)).toMatchObject({
        status: 'ERROR',
        error: 'InvalidLocalTips',
      });
    }
    expect((await request('PUT', `/listings/${listingId}/local-tips`, { tips: 42 }, host)).status).toBe(400);
    expect((await request('PUT', `/listings/${listingId}/local-tips`, {}, host)).status).toBe(400);
    expect((await request('PUT', `/listings/${listingId}/local-tips`, { tips: TIPS })).status).toBe(401);
    expect(await command('PUT', `/listings/${listingId}/local-tips`, { tips: 'Mine now.' }, traveller)).toMatchObject({
      status: 'ERROR',
      error: 'NotYourListing',
    });

    const own = (await (await request('GET', `/listings/${listingId}`, undefined, host)).json()) as Arrival;
    expect(own.localTips).toBe(TIPS);
  });
});

describe('Accounts → Listings', () => {
  it('lets a manager of an organisation made in Accounts, by the id it answered, write the tips of a listing in it; a viewer may not', async () => {
    const owner = await account('owner-tips-e2e@example.com', ['host']);
    const organisationId = (await command('POST', '/organisations', { name: 'Lisbon Lets' }, owner)).result!
      .id as string;
    const member = async (role: 'manager' | 'viewer') => {
      const email = `${role}-tips-e2e@example.com`;
      const token = await account(email, ['host']);
      await command('POST', `/organisations/${organisationId}/members`, { email, role }, owner);
      return token;
    };
    const manager = await member('manager');
    const viewer = await member('viewer');
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A room in Alfama',
          city: 'Lisbon',
          capacity: 2,
          nightlyPrice: 8000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        owner,
      )
    ).result!.id as string;
    expect(
      (await command('POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner)).status,
    ).toBe('SUCCESS');

    expect(await command('PUT', `/listings/${listingId}/local-tips`, { tips: TIPS }, viewer)).toMatchObject({
      status: 'ERROR',
      error: 'NotYourListing',
    });
    expect((await command('PUT', `/listings/${listingId}/local-tips`, { tips: TIPS }, manager)).status).toBe('SUCCESS');
    const read = (await (await request('GET', `/listings/${listingId}`, undefined, manager)).json()) as {
      organisationId: string;
      localTips: string | null;
    };
    expect(read).toMatchObject({ organisationId, localTips: TIPS });
  });
});

describe('Listings → Booking', () => {
  it('gives the tips of the listing Listings answered to the traveller of a paid stay there, with the arrival instructions, from the day before the arrival, and to no one else', async () => {
    const { host, traveller, listingId } = await hostAndListing('booked');
    const stranger = await account('stranger-tips-e2e@example.com', ['traveller']);
    const tomorrow = await paidStay('tomorrow', listingId, traveller, dayFromNow(1), dayFromNow(3));
    const booking = (await (await request('GET', `/bookings/${tomorrow}`, undefined, traveller)).json()) as {
      listingId: string;
    };
    expect(booking.listingId).toBe(listingId);

    // The payment is recorded on the booking once the provider's webhook is handled: the read waits for it.
    const read = await waitFor(
      () => readArrival(tomorrow, traveller),
      arrival => arrival.status === 200,
    );
    expect(read).toMatchObject({ status: 200, instructions: INSTRUCTIONS, localTips: TIPS });
    expect(await readArrival(tomorrow, host)).toMatchObject({ status: 200, localTips: TIPS });
    expect((await readArrival(tomorrow, stranger)).status).toBe(404);

    // A stay further away: neither the instructions nor the tips yet, by the same refusal.
    const later = await paidStay('later', listingId, traveller, dayFromNow(5), dayFromNow(7));
    const early = await readArrival(later, traveller);
    expect(early.status).toBe(403);
    expect(early.error).toBe('ArrivalInstructionsNotYet');
    expect(JSON.stringify(early)).not.toContain(TIPS);
    expect(await readArrival(later, host)).toMatchObject({ status: 200, localTips: TIPS });
  });
});
