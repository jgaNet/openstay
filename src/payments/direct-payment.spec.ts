import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication, Application } from '../app';
import { FakeProvider, startFakeProvider } from './fake-provider';

const PASSWORD = 'correct horse';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const DAY_MS = 86_400_000;
const PAYMENT_ENV = [
  'PAYMENT_PROVIDER_URL',
  'PAYMENT_PROVIDER_KEY',
  'PAYMENT_WEBHOOK_SECRET',
  'PAYMENT_TTL_SECONDS',
  'JOBS_INTERVAL_SECONDS',
] as const;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  token: string;
  email: string;
}

interface Payment {
  status: string;
  amount: number;
  fee: number;
  refunded: number;
  dueBy: string;
  verified: boolean;
}

interface BookingBody {
  id: string;
  status: string;
  total: number;
  payment: Payment | null;
  refund?: { amount: number; status: string };
}

interface HistoryEntry {
  status: string;
}

let directory: string;
const started: Application[] = [];
const providers: FakeProvider[] = [];
const savedEnvironment: Record<string, string | undefined> = {};

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-direct-payment-'));
  for (const name of PAYMENT_ENV) {
    savedEnvironment[name] = process.env[name];
    delete process.env[name];
  }
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  for (const provider of providers.splice(0)) {
    await provider.close();
  }
  for (const name of PAYMENT_ENV) {
    if (savedEnvironment[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnvironment[name];
  }
  rmSync(directory, { recursive: true, force: true });
});

const databasePath = () => join(directory, 'openstay.db');
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const nowSeconds = () => Math.floor(Date.now() / 1000);

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

interface StartOptions {
  paymentTtlSeconds?: number;
  jobsIntervalSeconds?: number;
  paymentProviderUrl?: string;
  paymentProviderKey?: string;
  paymentWebhookSecret?: string;
}

async function start(options: StartOptions = {}): Promise<Application> {
  const app = await createApplication({ databasePath: databasePath(), ...options });
  await app.start(0);
  started.push(app);
  return app;
}

/** A started server with a provider and a webhook secret, the way payments are set up on a server. */
async function withPayments(options: StartOptions = {}): Promise<{ app: Application; provider: FakeProvider }> {
  const provider = await startFakeProvider(KEY);
  providers.push(provider);
  const app = await start({
    paymentProviderUrl: provider.url,
    paymentProviderKey: KEY,
    paymentWebhookSecret: SECRET,
    ...options,
  });
  return { app, provider };
}

function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token, email };
}

const host = (app: Application) => account(app, 'host@example.com', ['host']);
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);

/** A published listing of the host, in the booking mode given (`instant` until the host says otherwise). */
async function published(app: Application, owner: Account, mode: 'instant' | 'request' = 'instant'): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  if (mode !== 'instant') {
    expect((await send(app, 'PUT', `/listings/${id}/booking-mode`, { mode }, owner.token)).status).toBe(200);
  }
  return id;
}

/** Books the stay from `from` to `to`, days from now, and answers the booking's id, expecting it to be made. */
async function bookingOf(app: Application, booker: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    booker.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, booker.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function read(app: Application, id: string, viewer: Account): Promise<BookingBody> {
  const response = await send(app, 'GET', `/bookings/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as BookingBody;
}

const declare = (app: Application, id: string, by: Account) =>
  send(app, 'POST', `/bookings/${id}/declare-paid`, undefined, by.token);

const pay = (app: Application, id: string, payer: Account) =>
  send(app, 'POST', `/bookings/${id}/pay`, undefined, payer.token);

/** A webhook body as the provider sends it: an event of the type, about the data, created now. */
function eventBody(type: string, data: object): string {
  return JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, type, created: nowSeconds(), data });
}

/** The headers the provider sends with a body: its signature over `<t>.<body>`, keyed with the secret. */
function signed(body: string): Record<string, string> {
  const t = nowSeconds();
  const signature = createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex');
  return { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` };
}

async function deliver(app: Application, type: string, data: object): Promise<number> {
  const body = eventBody(type, data);
  const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
    method: 'POST',
    headers: signed(body),
    body,
  });
  return response.status;
}

/** The provider's account is enabled, and the provider says so by its webhook. */
async function enable(app: Application, provider: FakeProvider, accountId: string): Promise<void> {
  provider.setStatus(accountId, 'enabled');
  expect(await deliver(app, 'account.updated', { id: accountId, status: 'enabled' })).toBe(200);
}

/** The host's payout account, opened at the provider. */
async function openAccount(app: Application, owner: Account): Promise<string> {
  const opened = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);
  expect(opened.status).toBe(201);
  return ((await opened.json()) as { id: string }).id;
}

/** A confirmed booking the host declared paid, answered with the booking as the host reads it. */
async function declaredBooking(app: Application, owner: Account, id: string): Promise<BookingBody> {
  const response = await declare(app, id, owner);
  expect(response.status).toBe(200);
  return (await response.json()) as BookingBody;
}

async function historyOf(app: Application, id: string, viewer: Account): Promise<HistoryEntry[]> {
  const response = await send(app, 'GET', `/bookings/${id}/history`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as HistoryEntry[];
}

describe('a host declares a due payment paid directly', () => {
  it('the host declares a due booking paid: it reads declared, for the total, never verified, and so does its traveller', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));

    const declared = await declaredBooking(app, owner, id);
    expect(declared.id).toBe(id);
    expect(declared.status).toBe('confirmed');
    expect(declared.payment).toEqual({
      status: 'declared',
      amount: declared.total,
      fee: 0,
      refunded: 0,
      dueBy: expect.any(String),
      verified: false,
      disputed: false,
    });

    const seen = await read(app, id, guest);
    expect(seen.payment).toEqual(declared.payment);
  });

  it('is refused (403) for the traveller, and anyone else who may see the booking is refused too; anyone else sees no such booking (404)', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const stranger = await traveller(app, 'stranger@example.com');
    const id = await bookingOf(app, guest, await published(app, owner));

    expect((await declare(app, id, guest)).status).toBe(403);
    expect((await declare(app, id, stranger)).status).toBe(404);
    expect((await read(app, id, guest)).payment?.status).toBe('due');
  });

  it('a manager of the listing’s organisation declares it too, and a viewer of it is refused (403)', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const manager = await account(app, 'manager@example.com', ['host']);
    const viewer = await account(app, 'viewer@example.com', ['host']);
    const listingId = await published(app, owner);
    const orgResponse = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token);
    expect(orgResponse.status).toBe(201);
    const orgId = ((await orgResponse.json()) as { id: string }).id;
    for (const [member, role] of [
      [manager, 'manager'],
      [viewer, 'viewer'],
    ] as const) {
      const added = await send(
        app,
        'POST',
        `/organisations/${orgId}/members`,
        { email: member.email, role },
        owner.token,
      );
      expect(added.status).toBe(201);
    }
    expect(
      (await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId: orgId }, owner.token))
        .status,
    ).toBe(200);
    const id = await bookingOf(app, guest, listingId);

    expect((await declare(app, id, viewer)).status).toBe(403);
    expect((await declare(app, id, manager)).status).toBe(200);
    expect((await read(app, id, guest)).payment?.status).toBe('declared');
  });

  it('is refused (409) once the payment is under way, paid, or already declared, and for a request waiting for its host', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await declaredBooking(app, owner, id);
    expect((await declare(app, id, owner)).status).toBe(409);

    const underWay = await bookingOf(app, guest, await published(app, owner), 20, 23);
    expect((await pay(app, underWay, guest)).status).toBe(201);
    expect((await declare(app, underWay, owner)).status).toBe(409);
    expect((await read(app, underWay, guest)).payment?.status).toBe('pending');

    const request = await bookingOf(app, guest, await published(app, owner, 'request'), 30, 33);
    expect((await read(app, request, guest)).payment).toBeNull();
    expect((await declare(app, request, owner)).status).toBe(409);
  });

  it('is refused (409) for a payment already paid through the provider', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    expect((await pay(app, id, guest)).status).toBe(201);
    const [payment] = [...provider.payments.values()];
    expect(await deliver(app, 'payment.succeeded', { id: payment.id, status: 'succeeded', fee: 0 })).toBe(200);

    expect((await declare(app, id, owner)).status).toBe(409);
    expect((await read(app, id, guest)).payment?.status).toBe('paid');
  });

  it('is never verified: no event of the provider makes a declared payment paid, and it stays declared', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await declaredBooking(app, owner, id);

    // The provider knows of no payment of this booking, so its events about one change nothing.
    expect(await deliver(app, 'payment.succeeded', { id: 'pay_unknown', status: 'succeeded', fee: 0 })).toBe(200);
    expect(await deliver(app, 'payment.failed', { id: 'pay_unknown', reason: 'declined' })).toBe(200);

    expect((await read(app, id, guest)).payment).toMatchObject({ status: 'declared', verified: false });
  });
});

describe('a declared booking', () => {
  it('cannot be paid through the provider: refused (409), and the provider is asked for no payment', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await declaredBooking(app, owner, id);

    const response = await pay(app, id, guest);
    expect(response.status).toBe(409);
    expect(provider.payments.size).toBe(0);
    expect((await read(app, id, guest)).payment?.status).toBe('declared');
  });

  it('does not lapse at its deadline, its nights stay taken, and it reads no lapsed step in its history', async () => {
    // Read only when asked: the background run is far away, so what is seen is the deadline itself.
    const { app } = await withPayments({ paymentTtlSeconds: 1, jobsIntervalSeconds: 3600 });
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await declaredBooking(app, owner, id);

    await pause(1200);
    const later = await read(app, id, guest);
    expect(later.status).toBe('confirmed');
    expect(later.payment?.status).toBe('declared');
    expect((await historyOf(app, id, guest)).map(entry => entry.status)).not.toContain('lapsed');
  });

  it('keeps its nights: another traveller cannot quote them, even past the deadline', async () => {
    const { app } = await withPayments({ paymentTtlSeconds: 1, jobsIntervalSeconds: 3600 });
    const owner = await host(app);
    const listingId = await published(app, owner);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, listingId);
    await declaredBooking(app, owner, id);

    await pause(1200);
    const other = await traveller(app, 'other@example.com');
    const quote = await send(
      app,
      'POST',
      '/quotes',
      { listingId, checkIn: daysFromToday(10), checkOut: daysFromToday(13), guests: 2 },
      other.token,
    );
    expect(quote.status).toBe(409);
  });

  it('gives no payout to its host, however its check-in stands', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const accountId = await openAccount(app, owner);
    await enable(app, provider, accountId);
    // A stay whose check-in is today: it would be paid out at once, had the money gone through OpenStay.
    const id = await bookingOf(app, guest, await published(app, owner), 0, 3);
    await declaredBooking(app, owner, id);

    // A webhook starts the background run, which pays what is due and nothing more.
    expect(await deliver(app, 'payment.failed', { id: 'pay_unknown', reason: 'declined' })).toBe(200);
    await pause(300);
    expect(provider.requests.filter(request => request.path === '/payouts')).toEqual([]);
    const listed = await send(app, 'GET', '/hosts/me/payouts', undefined, owner.token);
    expect(await listed.json()).toEqual([]);
  });

  it('is cancelled by its traveller without any refund asked of the provider', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await declaredBooking(app, owner, id);

    const cancelled = await send(app, 'POST', `/bookings/${id}/cancel`, undefined, guest.token);
    expect(cancelled.status).toBe(200);
    await pause(300);
    expect(provider.requests.filter(request => request.path === '/refunds')).toEqual([]);
    const after = await read(app, id, guest);
    expect(after.status).toBe('cancelled');
    expect(after.payment).toMatchObject({ status: 'declared', refunded: 0, verified: false });
  });

  it('cannot change its dates: refused (409), as a paid booking cannot', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    await declaredBooking(app, owner, id);

    const response = await send(
      app,
      'POST',
      `/bookings/${id}/change-dates`,
      { checkIn: daysFromToday(20), checkOut: daysFromToday(23) },
      guest.token,
    );
    expect(response.status).toBe(409);
    expect((await read(app, id, guest)).payment?.status).toBe('declared');
  });

  it('needs no provider: a server without one still takes the declaration, and refuses the traveller a payment (503)', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    expect((await declare(app, id, owner)).status).toBe(200);

    expect((await pay(app, id, guest)).status).toBe(503);
    expect((await read(app, id, guest)).payment?.status).toBe('declared');
  });
});
