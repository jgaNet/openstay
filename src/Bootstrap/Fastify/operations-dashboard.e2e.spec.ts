import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

/**
 * The operations dashboard (feature 99, ADR 97): what each context counts for it, read by an administrator through the API. The servers
 * run against a fake of the provider; the second is restarted on the same database with a later `CLOCK_OFFSET_DAYS`, which is how a
 * stay begins and how a stay becomes one that took place. Every count is read before and after, so the figures are deltas.
 */
const ADMIN = 'ops-dashboard-admin@example.com';
const PROVIDER_KEY = 'sk_test_ops_dashboard';
const WEBHOOK_SECRET = 'whsec_test_ops_dashboard';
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

type Dashboard = Record<string, number>;
const read = async (token: string): Promise<Dashboard> => {
  const response = await request('GET', '/admin/dashboard', undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Dashboard;
};

type Booking = { id: string; total: number; payment: { status: string } | null };
const readBooking = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;

/** A host with a published listing, a traveller who booked a stay from tomorrow, its payment due, and the administrator. */
async function scene(n: number) {
  const host = await account(`ops-dashboard-host-${n}@example.com`, ['host']);
  const traveller = await account(`ops-dashboard-traveller-${n}@example.com`, ['traveller']);
  const admin = await account(ADMIN, ['traveller']);
  const listingId = await listing(host.token);
  const bookingId = await book(traveller.token, listingId, day(1), day(3));
  // The payment follows the booking's confirmation through the outbox: it is paid once Payments has it, not before.
  const { total } = await waitFor(
    () => readBooking(bookingId, traveller.token),
    booking => booking.payment !== null,
  );
  return { host, traveller, admin, listingId, bookingId, total };
}

describe('Accounts → Backoffice', () => {
  it('lets an administrator read the dashboard and refuses everyone else with 403', async () => {
    await start(0);
    const admin = await account(ADMIN, ['traveller']);
    const traveller = await account('ops-dashboard-traveller-0@example.com', ['traveller']);

    expect((await request('GET', '/admin/dashboard', undefined, traveller.token)).status).toBe(403);
    expect((await request('GET', '/admin/dashboard')).status).toBe(401);
    expect(Object.keys(await read(admin.token)).sort()).toEqual(
      ['bookingsToday', 'failedPaymentsToday', 'heldPayouts', 'openClaims', 'openReports', 'unansweredTickets'].sort(),
    );
  });
});

describe('Booking → Backoffice', () => {
  it('counts the booking made today', async () => {
    await start(0);
    const host = await account('ops-dashboard-host-1@example.com', ['host']);
    const traveller = await account('ops-dashboard-traveller-1@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const before = await read(admin.token);

    await book(traveller.token, await listing(host.token), day(1), day(3));

    expect((await read(admin.token)).bookingsToday).toBe(before.bookingsToday + 1);
  });
});

describe('Payments → Backoffice', () => {
  it('counts a payment that failed today once, whatever the number of times the provider says it', async () => {
    await start(0);
    const { traveller, admin, bookingId, total } = await scene(2);
    const before = await read(admin.token);
    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller.token)).status).toBe('SUCCESS');
    const paymentId = `pay_${providerPayments}`;
    const failed = (id: string) => ({
      id,
      type: 'payment.failed',
      created: 1,
      data: { id: paymentId, amount: total, reference: bookingId, status: 'failed', reason: 'card_declined' },
    });

    expect(await webhook(failed('evt_ops_dashboard_failed_1'))).toBe(200);
    expect(await webhook(failed('evt_ops_dashboard_failed_1'))).toBe(200);
    expect(await webhook(failed('evt_ops_dashboard_failed_2'))).toBe(200);

    expect((await read(admin.token)).failedPaymentsToday).toBe(before.failedPaymentsToday + 1);
  });

  it('counts a paid booking whose stay has begun and whose host has no payout account as a held payout', async () => {
    await start(0);
    const { traveller, admin, bookingId, total } = await scene(3);
    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller.token)).status).toBe('SUCCESS');
    // The provider's payment is the one it gave this booking: a payment counted by hand would follow every earlier test's.
    const paymentId = `pay_${providerPayments}`;
    expect(
      await webhook({
        id: 'evt_ops_dashboard_pay_3',
        type: 'payment.succeeded',
        created: 1,
        data: { id: paymentId, amount: total, reference: bookingId, status: 'succeeded', fee: 360 },
      }),
    ).toBe(200);
    await waitFor(
      () => readBooking(bookingId, traveller.token),
      paid => paid.payment?.status === 'paid',
    );
    const waiting = await read(admin.token);
    await app.stop();

    await start(4);
    expect((await read(admin.token)).heldPayouts).toBe(waiting.heldPayouts + 1);
  });
});

describe('Support → Backoffice', () => {
  it('counts a claim waiting for a decision, open and answered, and a ticket not answered', async () => {
    await start(0);
    const { host, traveller, admin, bookingId } = await scene(4);
    await app.stop();

    await start(4);
    const before = await read(admin.token);
    const claimId = (
      await act(
        'POST',
        `/bookings/${bookingId}/claims`,
        { amount: 5000, description: 'The window was broken.' },
        traveller.token,
      )
    ).result!.id;
    expect((await read(admin.token)).openClaims).toBe(before.openClaims + 1);
    await act('POST', `/claims/${claimId}/answer`, { text: 'We replaced the window.' }, host.token);
    expect((await read(admin.token)).openClaims).toBe(before.openClaims + 1);
    expect(
      (await act('POST', `/admin/claims/${claimId}/decide`, { outcome: 'host', note: NOTE }, admin.token)).status,
    ).toBe('SUCCESS');
    expect((await read(admin.token)).openClaims).toBe(before.openClaims);

    const opened = await request('POST', '/support/tickets', { subject: 'Help', text: 'I need help' }, traveller.token);
    expect(opened.status).toBe(200);
    expect((await read(admin.token)).unansweredTickets).toBe(before.unansweredTickets + 1);
  });
});

describe('Moderation → Backoffice', () => {
  it('counts a report not yet closed', async () => {
    await start(0);
    const { traveller, admin, listingId } = await scene(5);
    const before = await read(admin.token);

    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token);
    expect(made.status).toBe(201);
    const reportId = ((await made.json()) as { id: string }).id;
    expect((await read(admin.token)).openReports).toBe(before.openReports + 1);

    expect((await act('POST', `/admin/reports/${reportId}/dismiss`, { note: 'Fine.' }, admin.token)).status).toBe(
      'SUCCESS',
    );
    expect((await read(admin.token)).openReports).toBe(before.openReports);
  });
});
