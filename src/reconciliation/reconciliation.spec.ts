import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication, Application } from '../app';
import { FakeProvider, ReceivedRequest, startFakeProvider } from '../payments/fake-provider';

const PASSWORD = 'correct horse';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const ADMIN = 'admin@example.com';
const DAY_MS = 86_400_000;
const PAYMENT_ENV = [
  'PAYMENT_PROVIDER_URL',
  'PAYMENT_PROVIDER_KEY',
  'PAYMENT_WEBHOOK_SECRET',
  'PAYMENT_TTL_SECONDS',
  'JOBS_INTERVAL_SECONDS',
  'ADMIN_EMAILS',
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
}

interface Mismatch {
  type: string;
  reference: string;
  provider: number | null;
  openstay: number | null;
}

interface Reconciliation {
  date: string;
  matched: number;
  mismatches: Mismatch[];
}

let directory: string;
const started: Application[] = [];
const providers: FakeProvider[] = [];
const savedEnvironment: Record<string, string | undefined> = {};

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-reconciliation-'));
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

/** Waits until `check` holds, looking again every 25 milliseconds; fails after five seconds. */
async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('the condition did not hold in time');
    await pause(25);
  }
}

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

/** An application with the provider, its webhooks, background work every second, and the administrators `adminEmails`. */
async function start(provider: FakeProvider | undefined, adminEmails = ADMIN): Promise<Application> {
  const app = await createApplication({
    databasePath: databasePath(),
    paymentProviderUrl: provider?.url,
    paymentProviderKey: provider === undefined ? undefined : KEY,
    paymentWebhookSecret: SECRET,
    jobsIntervalSeconds: 1,
    adminEmails,
  });
  await app.start(0);
  started.push(app);
  return app;
}

async function providerAt(): Promise<FakeProvider> {
  const provider = await startFakeProvider(KEY);
  providers.push(provider);
  return provider;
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
  return { id, token };
}

/** A published listing of the host. */
async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Books a three-night stay of the listing that starts `checkIn` days from today, answering the booking's id. */
async function bookingOf(app: Application, booker: Account, listingId: string, checkIn: number): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(checkIn), checkOut: daysFromToday(checkIn + 3), guests: 2 },
    booker.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, booker.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** A stay of the host's listing, booked by the traveller and paid. The provider's payment id is the last one it made. */
async function paidStay(
  app: Application,
  provider: FakeProvider,
  owner: Account,
  guest: Account,
  checkIn = 0,
): Promise<{ id: string; total: number; paymentId: string }> {
  const id = await bookingOf(app, guest, await published(app, owner), checkIn);
  const booked = await send(app, 'GET', `/bookings/${id}`, undefined, guest.token);
  const total = ((await booked.json()) as { total: number }).total;
  const response = await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token);
  expect(response.status).toBe(201);
  const paymentId = [...provider.payments.values()].at(-1)!.id;
  return { id, total, paymentId };
}

/** The host opens its payout account at the provider, and the provider enables it, saying so by its webhook. */
async function enableAccount(app: Application, provider: FakeProvider, owner: Account): Promise<void> {
  const opened = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);
  expect(opened.status).toBe(201);
  const accountId = ((await opened.json()) as { id: string }).id;
  provider.setStatus(accountId, 'enabled');
  expect(await deliver(app, 'account.updated', { id: accountId, status: 'enabled' }, '2020-01-01T00:00:00Z')).toBe(200);
}

/** A webhook body as the provider sends it: an event of the type, about the data, created at `createdAt`. */
function eventBody(type: string, data: object, createdAt: string): string {
  const created = Math.floor(Date.parse(createdAt) / 1000);
  return JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, type, created, data });
}

/** The headers the provider sends with a body: its signature over `<t>.<body>`, keyed with the secret. */
function signed(body: string): Record<string, string> {
  const t = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex');
  return { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` };
}

async function deliver(app: Application, type: string, data: object, createdAt: string): Promise<number> {
  const body = eventBody(type, data, createdAt);
  const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
    method: 'POST',
    headers: signed(body),
    body,
  });
  return response.status;
}

/** The provider says the payment succeeded with `fee`, at `at`. */
const succeed = (app: Application, paymentId: string, fee: number, at: string) =>
  deliver(app, 'payment.succeeded', { id: paymentId, status: 'succeeded', fee }, at);

/** The host refunds `amount` of a paid booking, and the provider is asked for it: `asks` refund requests in all, by now. */
async function hostRefund(
  app: Application,
  provider: FakeProvider,
  id: string,
  host: Account,
  amount: number,
  asks: number,
) {
  const response = await send(
    app,
    'POST',
    `/bookings/${id}/refunds`,
    { amount, reason: 'a broken shower' },
    host.token,
  );
  expect(response.status).toBe(201);
  await until(() => refundAsks(provider).length === asks);
}

/** The payout requests the provider received, in order. */
const payoutAsks = (provider: FakeProvider): ReceivedRequest[] =>
  provider.requests.filter(request => request.method === 'POST' && request.path === '/payouts');

/** The refund requests the provider received, in order. */
const refundAsks = (provider: FakeProvider): ReceivedRequest[] =>
  provider.requests.filter(request => request.method === 'POST' && request.path === '/refunds');

/** The provider reports a transaction of `amount` of `type` for `reference`, at `at`. */
function reportedBy(provider: FakeProvider, type: string, amount: number, reference: string, at: string): void {
  const number = provider.transactions.length + 1;
  provider.transactions.push({ id: `txn_${number}`, type, amount, reference, object: `obj_${number}`, at });
}

async function reconcile(app: Application, token: string, date: string): Promise<Reconciliation> {
  const response = await send(app, 'GET', `/admin/reconciliation?date=${date}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Reconciliation;
}

describe('the reconciliation of a day', () => {
  it('asks the provider for the day, and matches every movement that agrees with it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enableAccount(app, provider, owner);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId, 300, '2020-03-05T10:00:00Z')).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
    const payout = [...provider.payouts.values()].at(-1)!;
    expect(await deliver(app, 'payout.paid', { id: payout.id, reference: stay.id }, '2020-03-05T15:00:00Z')).toBe(200);

    reportedBy(provider, 'charge', stay.total, stay.id, '2020-03-05T10:00:00Z');
    reportedBy(provider, 'fee', -300, stay.id, '2020-03-05T10:00:00Z');
    reportedBy(provider, 'payout', -(stay.total - 300), stay.id, '2020-03-05T15:00:00Z');

    expect(await reconcile(app, admin.token, '2020-03-05')).toEqual({ date: '2020-03-05', matched: 3, mismatches: [] });
    expect(provider.requests.some(r => r.method === 'GET' && r.path === '/transactions?date=2020-03-05')).toBe(true);
  });

  it('adds up the amounts of each type and reference on each side, so refunds the provider reports as one agree', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId, 0, '2020-03-05T10:00:00Z')).toBe(200);

    await hostRefund(app, provider, stay.id, owner, 600, 1);
    expect(
      await deliver(
        app,
        'refund.succeeded',
        { id: 're_1', payment: stay.paymentId, amount: 600, status: 'succeeded' },
        '2020-03-05T12:00:00Z',
      ),
    ).toBe(200);
    await hostRefund(app, provider, stay.id, owner, 400, 2);
    expect(
      await deliver(
        app,
        'refund.succeeded',
        { id: 're_2', payment: stay.paymentId, amount: 400, status: 'succeeded' },
        '2020-03-05T13:00:00Z',
      ),
    ).toBe(200);

    reportedBy(provider, 'charge', stay.total, stay.id, '2020-03-05T10:00:00Z');
    reportedBy(provider, 'refund', -1000, stay.id, '2020-03-05T13:00:00Z');

    expect(await reconcile(app, admin.token, '2020-03-05')).toEqual({ date: '2020-03-05', matched: 2, mismatches: [] });
  });

  it('lists the mismatches by type then reference, each with both amounts, null on the side that has none', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId, 300, '2020-03-05T10:00:00Z')).toBe(200);

    reportedBy(provider, 'charge', stay.total, stay.id, '2020-03-05T10:00:00Z');
    reportedBy(provider, 'dispute', -5000, stay.id, '2020-03-05T11:00:00Z');

    expect(await reconcile(app, admin.token, '2020-03-05')).toEqual({
      date: '2020-03-05',
      matched: 1,
      mismatches: [
        { type: 'fee', reference: stay.id, provider: null, openstay: -300 },
        { type: 'dispute', reference: stay.id, provider: -5000, openstay: null },
      ],
    });
  });

  it('reports a pair whose amounts differ with both amounts', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId, 0, '2020-03-05T10:00:00Z')).toBe(200);

    reportedBy(provider, 'charge', stay.total - 1, stay.id, '2020-03-05T10:00:00Z');

    expect(await reconcile(app, admin.token, '2020-03-05')).toEqual({
      date: '2020-03-05',
      matched: 0,
      mismatches: [{ type: 'charge', reference: stay.id, provider: stay.total - 1, openstay: stay.total }],
    });
  });

  it('does not count a payout the provider has not yet said was paid', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enableAccount(app, provider, owner);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId, 300, '2020-03-05T10:00:00Z')).toBe(200);
    await until(() => payoutAsks(provider).length === 1);

    reportedBy(provider, 'charge', stay.total, stay.id, '2020-03-05T10:00:00Z');
    reportedBy(provider, 'fee', -300, stay.id, '2020-03-05T10:00:00Z');

    expect(await reconcile(app, admin.token, '2020-03-05')).toEqual({ date: '2020-03-05', matched: 2, mismatches: [] });
  });

  it('counts only the movements of the UTC day asked for', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);
    // Settled at the first instant of the next day: it belongs to that day, not the one before.
    expect(await succeed(app, stay.paymentId, 300, '2020-03-06T00:00:00Z')).toBe(200);

    reportedBy(provider, 'charge', stay.total, stay.id, '2020-03-06T00:00:00Z');
    reportedBy(provider, 'fee', -300, stay.id, '2020-03-06T00:00:00Z');

    expect(await reconcile(app, admin.token, '2020-03-05')).toEqual({ date: '2020-03-05', matched: 0, mismatches: [] });
    expect(await reconcile(app, admin.token, '2020-03-06')).toEqual({ date: '2020-03-06', matched: 2, mismatches: [] });
  });

  it('is open to an administrator only, matched by email whatever its case, and refuses everyone else (403), or no one signed in (401)', async () => {
    const provider = await providerAt();
    const app = await start(provider, ' Admin@Example.com , ops@example.com');
    const admin = await account(app, ADMIN, ['traveller']);
    const host = await account(app, 'host@example.com', ['host']);

    expect((await send(app, 'GET', '/admin/reconciliation?date=2020-03-05', undefined, admin.token)).status).toBe(200);
    expect((await send(app, 'GET', '/admin/reconciliation?date=2020-03-05', undefined, host.token)).status).toBe(403);
    expect((await send(app, 'GET', '/admin/reconciliation?date=2020-03-05')).status).toBe(401);
  });

  it('refuses everyone when no administrator is named', async () => {
    const provider = await providerAt();
    const app = await start(provider, '');
    const admin = await account(app, ADMIN, ['traveller']);

    expect((await send(app, 'GET', '/admin/reconciliation?date=2020-03-05', undefined, admin.token)).status).toBe(403);
  });

  it('refuses a date that is not a real day (400)', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);

    for (const date of ['2020-02-30', 'tomorrow', '2020-3-5']) {
      expect((await send(app, 'GET', `/admin/reconciliation?date=${date}`, undefined, admin.token)).status).toBe(400);
    }
    expect((await send(app, 'GET', '/admin/reconciliation', undefined, admin.token)).status).toBe(400);
  });

  it('is refused (503) on a server with no payment provider', async () => {
    const app = await start(undefined);
    const admin = await account(app, ADMIN, ['traveller']);

    expect((await send(app, 'GET', '/admin/reconciliation?date=2020-03-05', undefined, admin.token)).status).toBe(503);
  });

  it('is refused (503) when the provider does not answer as the API says', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const signedIn = await account(app, ADMIN, ['traveller']);
    provider.mode = 'down';
    expect((await send(app, 'GET', '/admin/reconciliation?date=2020-03-05', undefined, signedIn.token)).status).toBe(
      503,
    );
    provider.mode = 'malformed';
    expect((await send(app, 'GET', '/admin/reconciliation?date=2020-03-05', undefined, signedIn.token)).status).toBe(
      503,
    );
    provider.mode = 'ok';
    reportedBy(provider, 'chargeback', 100, 'booking', '2020-03-05T10:00:00Z');
    expect((await send(app, 'GET', '/admin/reconciliation?date=2020-03-05', undefined, signedIn.token)).status).toBe(
      503,
    );
  });
});

describe('the administrators', () => {
  it('refuses an administrator list that names something that is not an email address, when the server starts', async () => {
    await expect(
      createApplication({ databasePath: databasePath(), adminEmails: 'admin@example.com, not-an-email' }),
    ).rejects.toThrow('ADMIN_EMAILS is a comma-separated list of email addresses');
  });
});
