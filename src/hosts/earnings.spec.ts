import { createHmac } from 'node:crypto';
import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';
import { FakeProvider, ReceivedRequest, startFakeProvider } from '../payments/fake-provider';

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
}

interface Month {
  month: string;
  currency: string;
  charged: number;
  fees: number;
  refunded: number;
  paidOut: number;
}

interface Stay {
  id: string;
  total: number;
  paymentId: string;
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

/** Background work every second, so a payout is made within a second of being due. */
async function start(provider: FakeProvider): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    paymentProviderUrl: provider.url,
    paymentProviderKey: KEY,
    paymentWebhookSecret: SECRET,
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

/** A published listing of the host. */
async function published(app: Application, owner: Account, currency?: string): Promise<string> {
  const created = await send(
    app,
    'POST',
    '/listings',
    currency === undefined ? DESCRIPTION : { ...DESCRIPTION, currency },
    owner.token,
  );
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

/** A stay of the host's listing, booked by the traveller and paid through the provider. The provider's payment id is the last one it made. */
async function paidStay(
  app: Application,
  provider: FakeProvider,
  owner: Account,
  guest: Account,
  checkIn = 0,
  currency?: string,
): Promise<Stay> {
  const id = await bookingOf(app, guest, await published(app, owner, currency), checkIn);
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

/** The host refunds `amount` of a paid booking, and the provider is asked for it. */
async function hostRefund(app: Application, provider: FakeProvider, id: string, host: Account, amount: number) {
  const response = await send(
    app,
    'POST',
    `/bookings/${id}/refunds`,
    { amount, reason: 'a broken shower' },
    host.token,
  );
  expect(response.status).toBe(201);
  await until(() => refundAsks(provider).length === 1);
}

/** The payout requests the provider received, in order. */
const payoutAsks = (provider: FakeProvider): ReceivedRequest[] =>
  provider.requests.filter(request => request.method === 'POST' && request.path === '/payouts');

/** The refund requests the provider received, in order. */
const refundAsks = (provider: FakeProvider): ReceivedRequest[] =>
  provider.requests.filter(request => request.method === 'POST' && request.path === '/refunds');

/** The host's earnings by month of a year, as the API answers them. */
async function earningsOf(app: Application, host: Account, year: string, currency?: string): Promise<Month[]> {
  const query = currency === undefined ? '' : `&currency=${currency}`;
  const response = await send(app, 'GET', `/hosts/me/earnings?year=${year}${query}`, undefined, host.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Month[];
}

describe('the earnings of a host by month', () => {
  it('lists each month with a movement of the year, in order: the charges, fees, refunds and payouts of it, as positive amounts', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enableAccount(app, provider, owner);
    // A host is paid for a stay once it has begun, so this one checks in today.
    const march = await paidStay(app, provider, owner, guest, 0);
    expect(await succeed(app, march.paymentId, 300, '2020-03-05T10:00:00Z')).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
    const payout = [...provider.payouts.values()].at(-1)!;
    expect(await deliver(app, 'payout.paid', { id: payout.id, reference: march.id }, '2020-03-15T09:00:00Z')).toBe(200);
    const may = await paidStay(app, provider, owner, guest, 20);
    expect(await succeed(app, may.paymentId, 0, '2020-05-02T08:00:00Z')).toBe(200);

    expect(await earningsOf(app, owner, '2020')).toEqual([
      { month: '2020-03', currency: 'EUR', charged: march.total, fees: 300, refunded: 0, paidOut: march.total - 300 },
      { month: '2020-05', currency: 'EUR', charged: may.total, fees: 0, refunded: 0, paidOut: 0 },
    ]);
  });

  it('dates each movement by when the provider said it happened: a refund settled in a later month is in that month, and one still pending is not counted', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest, 30);
    expect(await succeed(app, stay.paymentId, 0, '2020-03-31T23:00:00Z')).toBe(200);
    await hostRefund(app, provider, stay.id, owner, 1000);

    expect(await earningsOf(app, owner, '2020')).toEqual([
      { month: '2020-03', currency: 'EUR', charged: stay.total, fees: 0, refunded: 0, paidOut: 0 },
    ]);

    const refund = provider.refunds.get('re_1')!;
    expect(
      await deliver(
        app,
        'refund.succeeded',
        { id: refund.id, payment: stay.paymentId, amount: 1000, status: 'succeeded' },
        '2020-04-02T12:00:00Z',
      ),
    ).toBe(200);

    expect(await earningsOf(app, owner, '2020')).toEqual([
      { month: '2020-03', currency: 'EUR', charged: stay.total, fees: 0, refunded: 0, paidOut: 0 },
      { month: '2020-04', currency: 'EUR', charged: 0, fees: 0, refunded: 1000, paidOut: 0 },
    ]);
  });

  it('counts nothing for a payment the host declared paid, nor for one the provider has not said succeeded', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await paidStay(app, provider, owner, guest, 10);
    const due = await bookingOf(app, guest, await published(app, owner), 20);
    const declared = await send(app, 'POST', `/bookings/${due}/declare-paid`, undefined, owner.token);
    expect(declared.status).toBe(200);

    // Both were made now, so they fall in this year; neither has a payment the provider said succeeded.
    const thisYear = String(new Date().getUTCFullYear());
    expect(await earningsOf(app, owner, thisYear)).toEqual([]);
  });

  it('does not count a dispute: a lost one is none of the four amounts, so a month with only a dispute is not listed', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest, 40);
    expect(await succeed(app, stay.paymentId, 0, '2020-06-10T10:00:00Z')).toBe(200);
    expect(
      await deliver(
        app,
        'dispute.created',
        { id: 'dp_1', payment: stay.paymentId, amount: stay.total },
        '2020-07-01T10:00:00Z',
      ),
    ).toBe(200);
    expect(
      await deliver(
        app,
        'dispute.closed',
        { id: 'dp_1', payment: stay.paymentId, amount: stay.total, outcome: 'lost' },
        '2020-07-20T10:00:00Z',
      ),
    ).toBe(200);

    expect(await earningsOf(app, owner, '2020')).toEqual([
      { month: '2020-06', currency: 'EUR', charged: stay.total, fees: 0, refunded: 0, paidOut: 0 },
    ]);
  });

  it('shows a host the earnings of its own bookings of the year asked for, and nothing to a host without any', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest, 10);
    const theirs = await paidStay(app, provider, other, guest, 20);
    const next = await paidStay(app, provider, owner, guest, 30);
    expect(await succeed(app, stay.paymentId, 0, '2020-03-05T10:00:00Z')).toBe(200);
    expect(await succeed(app, theirs.paymentId, 0, '2020-03-06T10:00:00Z')).toBe(200);
    expect(await succeed(app, next.paymentId, 0, '2021-03-05T10:00:00Z')).toBe(200);

    expect(await earningsOf(app, owner, '2020')).toEqual([
      { month: '2020-03', currency: 'EUR', charged: stay.total, fees: 0, refunded: 0, paidOut: 0 },
    ]);
    expect(await earningsOf(app, owner, '2021')).toEqual([
      { month: '2021-03', currency: 'EUR', charged: next.total, fees: 0, refunded: 0, paidOut: 0 },
    ]);
    expect(await earningsOf(app, other, '2020')).toEqual([
      { month: '2020-03', currency: 'EUR', charged: theirs.total, fees: 0, refunded: 0, paidOut: 0 },
    ]);
    const empty = await account(app, 'empty@example.com', ['host']);
    expect(await earningsOf(app, empty, '2020')).toEqual([]);
  });

  it('is for a host only (403 for a traveller), and takes a year as YYYY, refusing any other (400)', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);

    const asTraveller = await send(app, 'GET', '/hosts/me/earnings?year=2020', undefined, guest.token);
    expect(asTraveller.status).toBe(403);
    for (const query of ['', '?year=', '?year=20', '?year=2020-03', '?year=abcd', '?year=20201']) {
      const response = await send(app, 'GET', `/hosts/me/earnings${query}`, undefined, owner.token);
      expect(response.status).toBe(400);
    }
  });
});

describe('the earnings of a host in a currency', () => {
  it('counts the currency asked only: euros when none is asked, and each month says its currency', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const euros = await paidStay(app, provider, owner, guest, 10);
    const pounds = await paidStay(app, provider, owner, guest, 20, 'GBP');
    expect(await succeed(app, euros.paymentId, 300, '2020-03-05T10:00:00Z')).toBe(200);
    expect(await succeed(app, pounds.paymentId, 200, '2020-03-06T10:00:00Z')).toBe(200);

    expect(await earningsOf(app, owner, '2020')).toEqual([
      { month: '2020-03', currency: 'EUR', charged: euros.total, fees: 300, refunded: 0, paidOut: 0 },
    ]);
    expect(await earningsOf(app, owner, '2020', 'GBP')).toEqual([
      { month: '2020-03', currency: 'GBP', charged: pounds.total, fees: 200, refunded: 0, paidOut: 0 },
    ]);
    expect(await earningsOf(app, owner, '2020', 'CHF')).toEqual([]);
  });

  it('a payout counts in the currency it is paid in: pounds paid out are in the pounds of the month, and not in the euros', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enableAccount(app, provider, owner);
    // A host is paid for a stay once it has begun, so this one checks in today.
    const pounds = await paidStay(app, provider, owner, guest, 0, 'GBP');
    expect(await succeed(app, pounds.paymentId, 200, '2020-03-05T10:00:00Z')).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
    const payout = [...provider.payouts.values()].at(-1)!;
    expect(payout.currency).toBe('GBP');
    expect(await deliver(app, 'payout.paid', { id: payout.id, reference: pounds.id }, '2020-03-15T09:00:00Z')).toBe(
      200,
    );

    expect(await earningsOf(app, owner, '2020', 'GBP')).toEqual([
      { month: '2020-03', currency: 'GBP', charged: pounds.total, fees: 200, refunded: 0, paidOut: pounds.total - 200 },
    ]);
    expect(await earningsOf(app, owner, '2020')).toEqual([]);
  });

  it('a currency that is not one of the four is refused (400)', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);

    const response = await send(app, 'GET', '/hosts/me/earnings?year=2020&currency=USD', undefined, owner.token);
    expect(response.status).toBe(400);
  });
});
