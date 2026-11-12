import { createHmac } from 'node:crypto';
import { createApplication, Application } from '../app';
import type { Database } from '../database';
import { openFixture, testDatabase } from '../testing/database';
import { FakeProvider, ReceivedRequest, startFakeProvider } from './fake-provider';
import { PayoutPause, PayoutPauseStatus } from './payout-pause';
import { Payouts } from './payouts';
import { PaymentProvider } from './provider';
import { weekdayOf } from './payout-schedule';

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

interface PayoutBody {
  id: string;
  bookingIds: string[];
  amount: number;
  status: string;
  at: string;
}

interface AuditBody {
  id: string;
  at: string;
  adminId: string;
  action: string;
  subjectId: string;
  note: string | null;
}

let databaseUrl: string;
const started: Application[] = [];
const providers: FakeProvider[] = [];
const savedEnvironment: Record<string, string | undefined> = {};

beforeEach(async () => {
  databaseUrl = await testDatabase();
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
});

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const nowSeconds = () => Math.floor(Date.now() / 1000);

/** Waits until `check` holds, looking again every 25 milliseconds; fails after five seconds. */
async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('the condition did not hold in time');
    await wait(25);
  }
}

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

/** A server on the database, with the provider when one is given, the administrator's email set, and the background work every second. */
async function start(provider: FakeProvider | undefined): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    ...(provider === undefined ? {} : { paymentProviderUrl: provider.url, paymentProviderKey: KEY }),
    paymentWebhookSecret: SECRET,
    adminEmails: ADMIN,
    jobsIntervalSeconds: 1,
  });
  await app.start(0);
  started.push(app);
  return app;
}

/** Stops a server, and takes it out of the ones the test ends. */
async function stop(app: Application): Promise<void> {
  started.splice(started.indexOf(app), 1);
  await app.stop();
}

async function providerAt(): Promise<FakeProvider> {
  const provider = await startFakeProvider(KEY);
  providers.push(provider);
  return provider;
}

async function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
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
  return { id, token: await signIn(app, email) };
}

/** Signs an account in, answering its token. */
async function signIn(app: Application, email: string): Promise<string> {
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  return ((await signedIn.json()) as { token: string }).token;
}

/** A published listing of the host. */
async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** A stay of the listing that checks in `checkIn` days from today (0 is today), booked by the traveller and paid. */
async function paidStay(
  app: Application,
  provider: FakeProvider,
  owner: Account,
  guest: Account,
  checkIn = 0,
): Promise<{ id: string; total: number; paymentId: string }> {
  const listingId = await published(app, owner);
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(checkIn), checkOut: daysFromToday(checkIn + 3), guests: 2 },
    guest.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const booked = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
  expect(booked.status).toBe(201);
  const id = ((await booked.json()) as { id: string }).id;
  const total = (
    (await (await send(app, 'GET', `/bookings/${id}`, undefined, guest.token)).json()) as { total: number }
  ).total;
  expect((await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token)).status).toBe(201);
  const paymentId = [...provider.payments.values()].at(-1)!.id;
  return { id, total, paymentId };
}

/** The host opens its payout account at the provider, and the provider enables it, as its webhook says. */
async function enabledAccount(app: Application, provider: FakeProvider, owner: Account): Promise<string> {
  const opened = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);
  expect(opened.status).toBe(201);
  const accountId = ((await opened.json()) as { id: string }).id;
  provider.setStatus(accountId, 'enabled');
  expect(await deliver(app, 'account.updated', { id: accountId, status: 'enabled' })).toBe(200);
  return accountId;
}

/** A webhook as the provider sends it, signed now. Answers the status the server gives it. */
async function deliver(app: Application, type: string, data: object): Promise<number> {
  const body = JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, type, created: nowSeconds(), data });
  const t = nowSeconds();
  const signature = createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex');
  const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` },
    body,
  });
  return response.status;
}

const succeed = (app: Application, paymentId: string) =>
  deliver(app, 'payment.succeeded', { id: paymentId, status: 'succeeded', fee: 0 });

/** The payout requests the provider received, in order. */
const payoutAsks = (provider: FakeProvider): ReceivedRequest[] =>
  provider.requests.filter(request => request.method === 'POST' && request.path === '/payouts');

const keyOf = (request: ReceivedRequest) => String(request.headers['idempotency-key']);

async function pauseStatus(app: Application, token: string): Promise<PayoutPauseStatus> {
  const response = await send(app, 'GET', '/admin/payouts/status', undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as PayoutPauseStatus;
}

async function auditOfPayouts(app: Application, token: string): Promise<AuditBody[]> {
  const response = await send(app, 'GET', '/admin/audit?subjectId=payouts', undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as AuditBody[];
}

async function listed(app: Application, host: Account): Promise<PayoutBody[]> {
  const response = await send(app, 'GET', '/hosts/me/payouts', undefined, host.token);
  expect(response.status).toBe(200);
  return (await response.json()) as PayoutBody[];
}

/** Waits until the host's list satisfies `check`, looking again every 25 milliseconds; fails after five seconds. */
async function untilListed(app: Application, host: Account, check: (payouts: PayoutBody[]) => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!check(await listed(app, host))) {
    if (Date.now() > deadline) throw new Error('the list did not satisfy the condition in time');
    await wait(25);
  }
}

async function dashboardHeld(app: Application, token: string): Promise<number> {
  const response = await send(app, 'GET', '/admin/dashboard', undefined, token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { heldPayouts: number }).heldPayouts;
}

describe('pausing the payouts: the administrator’s routes', () => {
  it('an administrator pauses the payouts with a reason, reads the pause as it stands, and the audit log shows it', async () => {
    const app = await start(undefined);
    const admin = await account(app, ADMIN, ['traveller']);
    expect(await pauseStatus(app, admin.token)).toEqual({ paused: false, since: null, reason: null });

    const paused = await send(app, 'POST', '/admin/payouts/pause', { reason: 'fraud under way' }, admin.token);
    expect(paused.status).toBe(200);
    const body = (await paused.json()) as PayoutPauseStatus;
    expect(body).toEqual({ paused: true, since: expect.any(String), reason: 'fraud under way' });
    expect(await pauseStatus(app, admin.token)).toEqual(body);

    expect(await auditOfPayouts(app, admin.token)).toEqual([
      {
        id: expect.any(String),
        at: body.since,
        adminId: admin.id,
        action: 'payouts-paused',
        subjectId: 'payouts',
        note: 'fraud under way',
      },
    ]);
  });

  it('answers 403 to anyone but an administrator, and 401 to no one signed in, and changes nothing', async () => {
    const app = await start(undefined);
    await account(app, ADMIN, ['traveller']);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);

    for (const token of [host.token, guest.token]) {
      expect((await send(app, 'POST', '/admin/payouts/pause', { reason: 'x' }, token)).status).toBe(403);
      expect((await send(app, 'POST', '/admin/payouts/resume', undefined, token)).status).toBe(403);
      expect((await send(app, 'GET', '/admin/payouts/status', undefined, token)).status).toBe(403);
    }
    expect((await send(app, 'POST', '/admin/payouts/pause', { reason: 'x' })).status).toBe(401);
    expect((await send(app, 'POST', '/admin/payouts/resume')).status).toBe(401);
    expect((await send(app, 'GET', '/admin/payouts/status')).status).toBe(401);

    const admin = await signIn(app, ADMIN);
    expect(await pauseStatus(app, admin)).toEqual({ paused: false, since: null, reason: null });
  });

  it('refuses a pause while paused and a resume while not, writing nothing for either; the log keeps each change, oldest first', async () => {
    const app = await start(undefined);
    const admin = await account(app, ADMIN, ['traveller']);

    expect((await send(app, 'POST', '/admin/payouts/resume', undefined, admin.token)).status).toBe(409);
    expect((await send(app, 'POST', '/admin/payouts/pause', { reason: 'first' }, admin.token)).status).toBe(200);
    expect((await send(app, 'POST', '/admin/payouts/pause', { reason: 'second' }, admin.token)).status).toBe(409);
    expect(await pauseStatus(app, admin.token)).toMatchObject({ paused: true, reason: 'first' });

    expect((await send(app, 'POST', '/admin/payouts/resume', undefined, admin.token)).status).toBe(200);
    expect((await send(app, 'POST', '/admin/payouts/resume', undefined, admin.token)).status).toBe(409);
    expect(await pauseStatus(app, admin.token)).toEqual({ paused: false, since: null, reason: null });

    const entries = await auditOfPayouts(app, admin.token);
    expect(entries.map(entry => [entry.action, entry.note])).toEqual([
      ['payouts-paused', 'first'],
      ['payouts-resumed', null],
    ]);
    expect(entries[0].at <= entries[1].at).toBe(true);
  });

  it('refuses a reason that is empty or longer than 500 characters, and accepts one of 500', async () => {
    const app = await start(undefined);
    const admin = await account(app, ADMIN, ['traveller']);

    expect((await send(app, 'POST', '/admin/payouts/pause', { reason: '' }, admin.token)).status).toBe(400);
    expect((await send(app, 'POST', '/admin/payouts/pause', { reason: 'x'.repeat(501) }, admin.token)).status).toBe(
      400,
    );
    expect(await pauseStatus(app, admin.token)).toMatchObject({ paused: false });

    expect((await send(app, 'POST', '/admin/payouts/pause', { reason: 'x'.repeat(500) }, admin.token)).status).toBe(
      200,
    );
  });

  it('pausing and resuming need no payment provider', async () => {
    const app = await start(undefined);
    const admin = await account(app, ADMIN, ['traveller']);

    expect((await send(app, 'POST', '/admin/payouts/pause', { reason: 'no provider here' }, admin.token)).status).toBe(
      200,
    );
    expect((await send(app, 'POST', '/admin/payouts/resume', undefined, admin.token)).status).toBe(200);
  });
});

describe('while paused, no payout is sent', () => {
  it('a booking due is not paid while paused, and is paid once, at the next run after the resume', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const accountId = await enabledAccount(app, provider, owner);
    expect((await send(app, 'POST', '/admin/payouts/pause', { reason: 'incident' }, admin.token)).status).toBe(200);

    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await wait(2500);
    expect(payoutAsks(provider)).toHaveLength(0);
    expect(await listed(app, owner)).toEqual([]);

    expect((await send(app, 'POST', '/admin/payouts/resume', undefined, admin.token)).status).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
    expect(payoutAsks(provider)[0].body).toEqual({
      account: accountId,
      amount: stay.total,
      reference: stay.id,
      currency: 'EUR',
    });
    await wait(2500);
    expect(payoutAsks(provider)).toHaveLength(1);
    expect(provider.payouts.size).toBe(1);
  });

  it('payments go on while paused: a payment that succeeds is recorded, and the dashboard holds its booking', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enabledAccount(app, provider, owner);
    expect((await send(app, 'POST', '/admin/payouts/pause', { reason: 'incident' }, admin.token)).status).toBe(200);

    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await wait(1500);
    expect(payoutAsks(provider)).toHaveLength(0);
    expect(await dashboardHeld(app, admin.token)).toBe(1);
  });

  it('a payout asked before the pause is still followed up: its paid report reads paid while paused', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enabledAccount(app, provider, owner);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length === 1);

    expect((await send(app, 'POST', '/admin/payouts/pause', { reason: 'incident' }, admin.token)).status).toBe(200);
    const payout = [...provider.payouts.values()][0];
    expect(await deliver(app, 'payout.paid', { ...payout, status: 'paid' })).toBe(200);
    await untilListed(app, owner, payouts => payouts[0]?.status === 'paid');
    await wait(1200);
    expect(payoutAsks(provider)).toHaveLength(1);
  });

  it('a payout reported failed while paused waits, and is asked again with a new key once resumed', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enabledAccount(app, provider, owner);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length === 1);

    expect((await send(app, 'POST', '/admin/payouts/pause', { reason: 'incident' }, admin.token)).status).toBe(200);
    const failed = [...provider.payouts.values()][0];
    expect(await deliver(app, 'payout.failed', { ...failed, status: 'failed' })).toBe(200);
    await wait(1500);
    expect(payoutAsks(provider)).toHaveLength(1);
    expect((await listed(app, owner)).map(payout => payout.status)).toEqual(['failed']);

    expect((await send(app, 'POST', '/admin/payouts/resume', undefined, admin.token)).status).toBe(200);
    await until(() => payoutAsks(provider).length === 2);
    expect(payoutAsks(provider)[1].body).toEqual(payoutAsks(provider)[0].body);
    expect(keyOf(payoutAsks(provider)[1])).not.toBe(keyOf(payoutAsks(provider)[0]));
  });

  it('a weekly host whose weekday comes during the pause is paid at the resume, the same day', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enabledAccount(app, provider, owner);
    const weekday = weekdayOf(Date.now());
    expect(
      (await send(app, 'PUT', '/hosts/me/payout-schedule', { schedule: 'weekly', weekday }, owner.token)).status,
    ).toBe(200);
    expect((await send(app, 'POST', '/admin/payouts/pause', { reason: 'incident' }, admin.token)).status).toBe(200);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await wait(1500);
    expect(payoutAsks(provider)).toHaveLength(0);

    expect((await send(app, 'POST', '/admin/payouts/resume', undefined, admin.token)).status).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
    expect(payoutAsks(provider)[0].body).toMatchObject({ amount: stay.total, reference: stay.id });
  });
});

describe('a pause holds', () => {
  it('across a server killed and started again, which starts paused', async () => {
    const provider = await providerAt();
    const first = await start(provider);
    const admin = await account(first, ADMIN, ['traveller']);
    const owner = await account(first, 'host@example.com', ['host']);
    const guest = await account(first, 'traveller@example.com', ['traveller']);
    await enabledAccount(first, provider, owner);
    const paused = (await (
      await send(first, 'POST', '/admin/payouts/pause', { reason: 'incident' }, admin.token)
    ).json()) as PayoutPauseStatus;
    await stop(first);

    const second = await start(provider);
    const adminToken = await signIn(second, ADMIN);
    expect(await pauseStatus(second, adminToken)).toEqual(paused);
    const stay = await paidStay(second, provider, owner, guest);
    expect(await succeed(second, stay.paymentId)).toBe(200);
    await wait(1500);
    expect(payoutAsks(provider)).toHaveLength(0);

    expect((await send(second, 'POST', '/admin/payouts/resume', undefined, adminToken)).status).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
  });

  it('on every server sharing the database: a pause made on one stops the payouts of the other', async () => {
    const provider = await providerAt();
    const first = await start(provider);
    const second = await start(provider);
    const admin = await account(first, ADMIN, ['traveller']);
    const owner = await account(first, 'host@example.com', ['host']);
    const guest = await account(first, 'traveller@example.com', ['traveller']);
    await enabledAccount(first, provider, owner);
    expect((await send(first, 'POST', '/admin/payouts/pause', { reason: 'incident' }, admin.token)).status).toBe(200);

    const stay = await paidStay(second, provider, owner, guest);
    expect(await succeed(second, stay.paymentId)).toBe(200);
    await wait(1500);
    expect(payoutAsks(provider)).toHaveLength(0);
    expect(await pauseStatus(second, admin.token)).toMatchObject({ paused: true, reason: 'incident' });

    expect((await send(second, 'POST', '/admin/payouts/resume', undefined, admin.token)).status).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
    await wait(1500);
    expect(payoutAsks(provider)).toHaveLength(1);
    expect(provider.payouts.size).toBe(1);
  });
});

describe('a pause and an ask already under way', () => {
  /** A database with a host whose payout account is enabled, and two payouts opened and not yet asked of the provider. */
  async function openedPayouts(): Promise<{ database: Database; pauses: PayoutPause }> {
    const database = await openFixture(await testDatabase());
    const at = new Date().toISOString();
    await database
      .prepare(
        'INSERT INTO accounts (id, email, email_key, password_hash, roles, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('admin-1', ADMIN, ADMIN, 'x', 'traveller', at);
    await database
      .prepare(
        'INSERT INTO accounts (id, email, email_key, password_hash, roles, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('host-1', 'host@example.com', 'host@example.com', 'x', 'host', at);
    await database
      .prepare('INSERT INTO payout_accounts (host_id, id, status, onboarding_url, created_at) VALUES (?, ?, ?, ?, ?)')
      .run('host-1', 'acct-1', 'enabled', 'https://example.test/onboard', at);
    for (const id of ['p1', 'p2']) {
      await database
        .prepare(
          'INSERT INTO payouts (id, host_id, account_id, reference, amount, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(id, 'host-1', 'acct-1', `ref-${id}`, 1000, 'opening', at);
    }
    return { database, pauses: new PayoutPause(database) };
  }

  it('a pause waits for the payout ask under way, and no payout is asked once the pause is answered', async () => {
    const { database, pauses } = await openedPayouts();
    const asked: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>(resolve => (release = resolve));
    const provider = {
      async createPayout(_account: string, _amount: number, _currency: unknown, _reference: string, key: string) {
        asked.push(key);
        if (asked.length === 1) await gate;
        return { id: `provider-${key}` };
      },
    } as unknown as PaymentProvider;
    const payouts = new Payouts(database, provider, pauses);

    const sending = payouts.send();
    await until(() => asked.length === 1);
    let answered = false;
    const pausing = pauses.pause('admin-1', 'incident').then(status => {
      answered = true;
      return status;
    });
    await wait(300);
    expect(answered).toBe(false);

    release();
    await sending;
    expect(await pausing).toEqual({ paused: true, since: expect.any(String), reason: 'incident' });
    expect(asked).toEqual(['p1']);
    expect(await database.prepare("SELECT status FROM payouts WHERE id = 'p1'").get()).toEqual({ status: 'pending' });
    expect(await database.prepare("SELECT status FROM payouts WHERE id = 'p2'").get()).toEqual({ status: 'opening' });

    await payouts.send();
    expect(asked).toEqual(['p1']);

    await pauses.resume('admin-1');
    await payouts.send();
    expect(asked).toEqual(['p1', 'p2']);
  });
});

describe('the operations dashboard while paused', () => {
  it('counts every booking owed a payout as held while paused, whatever its host’s account', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    // The host's account is never enabled here, so the booking is held for that reason too, with or without the pause: the count is one.
    expect((await send(app, 'POST', '/admin/payouts/pause', { reason: 'incident' }, admin.token)).status).toBe(200);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await wait(1200);
    expect(await dashboardHeld(app, admin.token)).toBe(1);
  });

  it('counts a booking held by the pause alone, and once the payout is made it is no longer held', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enabledAccount(app, provider, owner);
    expect((await send(app, 'POST', '/admin/payouts/pause', { reason: 'incident' }, admin.token)).status).toBe(200);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await wait(1200);
    expect(await dashboardHeld(app, admin.token)).toBe(1);

    expect((await send(app, 'POST', '/admin/payouts/resume', undefined, admin.token)).status).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
    expect(await dashboardHeld(app, admin.token)).toBe(0);
  });

  it('counts nothing held while not paused, for a booking whose host’s account is enabled', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enabledAccount(app, provider, owner);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
    expect(await dashboardHeld(app, admin.token)).toBe(0);
  });
});
