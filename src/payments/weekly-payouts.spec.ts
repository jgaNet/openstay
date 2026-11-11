import { createHmac, randomUUID } from 'node:crypto';
import { createApplication, Application } from '../app';
import { dateText } from '../dates';
import { openFixture, testDatabase } from '../testing/database';
import { FakeProvider, ReceivedRequest, startFakeProvider } from './fake-provider';

const PASSWORD = 'correct horse';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const ADMIN = 'admin@example.com';
const DAY_MS = 86_400_000;
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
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

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const nowSeconds = () => Math.floor(Date.now() / 1000);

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

/** The weekday, in UTC, of the day `days` from today (0 is today): the day a weekly host is paid on, or not. */
function weekdayOf(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return WEEKDAYS[(new Date(today + days * DAY_MS).getUTCDay() + 6) % 7];
}

/** Background work every second, so a payout is made within a second of being due. */
async function start(provider: FakeProvider): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    paymentProviderUrl: provider.url,
    paymentProviderKey: KEY,
    paymentWebhookSecret: SECRET,
    adminEmails: ADMIN,
    jobsIntervalSeconds: 1,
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
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

/** The host chooses its payout schedule. */
async function choose(app: Application, host: Account, body: object): Promise<void> {
  const response = await send(app, 'PUT', '/hosts/me/payout-schedule', body, host.token);
  expect(response.status).toBe(200);
}

/** A published listing of the host. */
async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Books a three-night stay of the listing that starts `checkIn` days from today (0 is today), answering the booking's id. */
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

/** A stay of the host's listing, booked by the traveller, checking in today, and paid. The provider's payment id is the last one it made. */
async function paidStay(
  app: Application,
  provider: FakeProvider,
  owner: Account,
  guest: Account,
): Promise<{ id: string; total: number; paymentId: string }> {
  const id = await bookingOf(app, guest, await published(app, owner), 0);
  const booked = await send(app, 'GET', `/bookings/${id}`, undefined, guest.token);
  const total = ((await booked.json()) as { total: number }).total;
  const response = await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token);
  expect(response.status).toBe(201);
  const paymentId = [...provider.payments.values()].at(-1)!.id;
  return { id, total, paymentId };
}

/** The host opens its payout account at the provider, answering the provider's id for it. It is still pending. */
async function openAccount(app: Application, owner: Account): Promise<string> {
  const opened = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);
  expect(opened.status).toBe(201);
  return ((await opened.json()) as { id: string }).id;
}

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

const succeed = (app: Application, paymentId: string, fee = 0) =>
  deliver(app, 'payment.succeeded', { id: paymentId, status: 'succeeded', fee });

/** The payout requests the provider received, in order. */
const payoutAsks = (provider: FakeProvider): ReceivedRequest[] =>
  provider.requests.filter(request => request.method === 'POST' && request.path === '/payouts');

/** The idempotency key a request was sent with, as text: the payout's own id in OpenStay. */
const keyOf = (request: ReceivedRequest) => String(request.headers['idempotency-key']);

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
    await pause(25);
  }
}

describe('a weekly payout', () => {
  it('on its weekday pays the bookings due to the host together, in one payout referenced by its own id', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await choose(app, owner, { schedule: 'weekly', weekday: weekdayOf(0) });
    const accountId = await openAccount(app, owner);
    // Both stays are paid while the account is pending, so both fall due at once when it is enabled.
    const first = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, first.paymentId, 300)).toBe(200);
    const second = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, second.paymentId)).toBe(200);
    expect(payoutAsks(provider)).toHaveLength(0);

    await enable(app, provider, accountId);

    await until(() => payoutAsks(provider).length === 1);
    const [ask] = payoutAsks(provider);
    expect(ask.body).toEqual({
      currency: 'EUR',
      account: accountId,
      amount: first.total - 300 + second.total,
      reference: keyOf(ask),
    });
    expect([first.id, second.id]).not.toContain(keyOf(ask));
    await untilListed(app, owner, payouts => payouts.length === 1 && payouts[0].status === 'pending');
    expect(await listed(app, owner)).toEqual([
      {
        currency: 'EUR',
        id: keyOf(ask),
        bookingIds: [first.id, second.id],
        amount: first.total - 300 + second.total,
        status: 'pending',
        at: expect.any(String),
      },
    ]);
  });

  it('is paid nothing on the other days: its booking waits for the weekday, and is then paid alone, referenced by its id', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const accountId = await openAccount(app, owner);
    await enable(app, provider, accountId);
    await choose(app, owner, { schedule: 'weekly', weekday: weekdayOf(1) });
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);

    await pause(1500);
    expect(payoutAsks(provider)).toHaveLength(0);
    expect(await listed(app, owner)).toEqual([]);

    await choose(app, owner, { schedule: 'weekly', weekday: weekdayOf(0) });
    await until(() => payoutAsks(provider).length === 1);
    expect(payoutAsks(provider)[0].body).toEqual({
      account: accountId,
      amount: stay.total,
      reference: stay.id,
      currency: 'EUR',
    });
  });

  it('is one payout a day: a booking that falls due after that day’s payout is paid on the next weekday', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const accountId = await openAccount(app, owner);
    await enable(app, provider, accountId);
    await choose(app, owner, { schedule: 'weekly', weekday: weekdayOf(0) });
    const first = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, first.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length === 1);

    const second = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, second.paymentId)).toBe(200);

    await pause(1500);
    expect(payoutAsks(provider)).toHaveLength(1);
    expect((await listed(app, owner)).map(payout => payout.bookingIds)).toEqual([[first.id]]);
  });

  it('a payout of one booking keeps the booking as its reference, and a switch from daily pays nothing twice and skips nothing', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const accountId = await openAccount(app, owner);
    await enable(app, provider, accountId);
    // Paid daily (the default) until the host chooses a weekly schedule on today's weekday.
    const first = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, first.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
    expect(payoutAsks(provider)[0].body).toEqual({
      account: accountId,
      amount: first.total,
      reference: first.id,
      currency: 'EUR',
    });

    await choose(app, owner, { schedule: 'weekly', weekday: weekdayOf(0) });
    await pause(1500);
    expect(payoutAsks(provider)).toHaveLength(1);

    // A booking that falls due after the switch is not held for a week: today is the weekday, and no weekly payout is made today yet.
    const second = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, second.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length === 2);
    expect(payoutAsks(provider)[1].body).toEqual({
      account: accountId,
      amount: second.total,
      reference: second.id,
      currency: 'EUR',
    });
    expect((await listed(app, owner)).map(payout => payout.bookingIds)).toEqual([[second.id], [first.id]]);
  });

  it('a host switched from weekly to daily is paid what is due at once, and a booking already paid is not paid again', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const accountId = await openAccount(app, owner);
    await enable(app, provider, accountId);
    await choose(app, owner, { schedule: 'weekly', weekday: weekdayOf(1) });
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await pause(1500);
    expect(payoutAsks(provider)).toHaveLength(0);

    await choose(app, owner, { schedule: 'daily' });
    await until(() => payoutAsks(provider).length === 1);
    expect(payoutAsks(provider)[0].body).toEqual({
      account: accountId,
      amount: stay.total,
      reference: stay.id,
      currency: 'EUR',
    });
    await pause(1500);
    expect(payoutAsks(provider)).toHaveLength(1);
  });

  it('that fails is not paid again the same day: its bookings are paid on the host’s next weekday, and the failed payout reads failed', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await choose(app, owner, { schedule: 'weekly', weekday: weekdayOf(0) });
    const accountId = await openAccount(app, owner);
    const first = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, first.paymentId)).toBe(200);
    const second = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, second.paymentId)).toBe(200);
    await enable(app, provider, accountId);
    await until(() => payoutAsks(provider).length === 1);

    const failed = [...provider.payouts.values()][0];
    expect(await deliver(app, 'payout.failed', { ...failed, status: 'failed' })).toBe(200);

    await untilListed(app, owner, payouts => payouts.length === 1 && payouts[0].status === 'failed');
    await pause(1500);
    expect(payoutAsks(provider)).toHaveLength(1);
    expect(await listed(app, owner)).toEqual([
      {
        currency: 'EUR',
        id: keyOf(payoutAsks(provider)[0]),
        bookingIds: [first.id, second.id],
        amount: expect.any(Number),
        status: 'failed',
        at: expect.any(String),
      },
    ]);
  });

  it('reads paid once the provider reports its reference paid, and the host’s statement shows each booking it pays', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await choose(app, owner, { schedule: 'weekly', weekday: weekdayOf(0) });
    const accountId = await openAccount(app, owner);
    const first = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, first.paymentId)).toBe(200);
    const second = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, second.paymentId)).toBe(200);
    await enable(app, provider, accountId);
    await until(() => payoutAsks(provider).length === 1);

    const paidOut = [...provider.payouts.values()][0];
    expect(await deliver(app, 'payout.paid', { ...paidOut, status: 'paid' })).toBe(200);

    await untilListed(app, owner, payouts => payouts.length === 1 && payouts[0].status === 'paid');
    const response = await send(
      app,
      'GET',
      `/hosts/me/statement?from=${daysFromToday(-1)}&to=${daysFromToday(2)}`,
      undefined,
      owner.token,
    );
    const statement = (await response.json()) as { lines: { type: string; bookingId: string; amount: number }[] };
    const payouts = statement.lines.filter(line => line.type === 'payout');
    expect(payouts).toHaveLength(2);
    expect(payouts).toEqual(
      expect.arrayContaining([
        { at: expect.any(String), type: 'payout', bookingId: first.id, amount: -first.total },
        { at: expect.any(String), type: 'payout', bookingId: second.id, amount: -second.total },
      ]),
    );
  });

  it('is reconciled with the provider by its reference: the bookings it pays match one payout the provider made', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await choose(app, owner, { schedule: 'weekly', weekday: weekdayOf(0) });
    const accountId = await openAccount(app, owner);
    const first = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, first.paymentId)).toBe(200);
    const second = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, second.paymentId)).toBe(200);
    await enable(app, provider, accountId);
    await until(() => payoutAsks(provider).length === 1);
    const paidOut = [...provider.payouts.values()][0];
    expect(await deliver(app, 'payout.paid', { ...paidOut, status: 'paid' })).toBe(200);
    await untilListed(app, owner, payouts => payouts.length === 1 && payouts[0].status === 'paid');

    const day = dateText(Date.now());
    const at = `${day}T12:00:00.000Z`;
    const report = (type: string, amount: number, reference: string) =>
      provider.transactions.push({
        id: `txn_${provider.transactions.length + 1}`,
        type,
        amount,
        currency: 'EUR',
        reference,
        object: `obj_${provider.transactions.length + 1}`,
        at,
      });
    report('charge', first.total, first.id);
    report('charge', second.total, second.id);
    report('payout', -(first.total + second.total), paidOut.reference);

    const response = await send(app, 'GET', `/admin/reconciliation?date=${day}`, undefined, admin.token);
    expect(await response.json()).toEqual({ date: day, matched: 3, mismatches: [] });
  });

  it('is carried over from a database kept before weekly payouts: the payout of one booking is listed, and its booking is not paid again', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const accountId = await openAccount(app, owner);
    // Paid while the account is pending, so no payout is made for it by the application.
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);

    // A payout as the database kept it before weekly payouts: its booking in its own column, its reference not yet set.
    const when = '2020-01-02T03:04:05.000Z';
    const before = await openFixture(databaseUrl);
    await before.exec('ALTER TABLE payouts ALTER COLUMN reference DROP NOT NULL');
    await before
      .prepare(
        `INSERT INTO payouts (id, booking_id, host_id, account_id, reference, amount, status, created_at, settled_at)
         VALUES (?, ?, ?, ?, NULL, ?, 'paid', ?, ?)`,
      )
      .run(randomUUID(), stay.id, owner.id, accountId, stay.total, when, when);
    // The preparation a start runs over that database: the payout is carried over to the payouts of bookings.
    await openFixture(databaseUrl);

    await enable(app, provider, accountId);
    await pause(1500);
    expect(payoutAsks(provider)).toHaveLength(0);
    expect(await listed(app, owner)).toEqual([
      { id: expect.any(String), bookingIds: [stay.id], amount: stay.total, currency: 'EUR', status: 'paid', at: when },
    ]);
  });
});
