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

interface Line {
  at: string;
  type: string;
  bookingId: string;
  amount: number;
}

interface StatementBody {
  currency: string;
  lines: Line[];
  balance: number;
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

/** A stay of the host's listing, booked by the traveller and paid. The provider's payment id is the last one it made. */
async function paidStay(
  app: Application,
  provider: FakeProvider,
  owner: Account,
  guest: Account,
  checkIn = 0,
  currency?: string,
): Promise<{ id: string; total: number; paymentId: string }> {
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

async function statement(app: Application, host: Account, from: string, to: string): Promise<StatementBody> {
  const response = await send(app, 'GET', `/hosts/me/statement?from=${from}&to=${to}`, undefined, host.token);
  expect(response.status).toBe(200);
  return (await response.json()) as StatementBody;
}

/** The host's statement of a range in `currency`, or of the default currency when none is given. */
async function statementIn(
  app: Application,
  host: Account,
  from: string,
  to: string,
  currency?: string,
): Promise<StatementBody> {
  const query = currency === undefined ? '' : `&currency=${currency}`;
  const response = await send(app, 'GET', `/hosts/me/statement?from=${from}&to=${to}${query}`, undefined, host.token);
  expect(response.status).toBe(200);
  return (await response.json()) as StatementBody;
}

describe('the statement of a host', () => {
  it('lists a payment and its fee at the time the provider said it succeeded, the charge first, and the balance is what they leave', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);

    expect(await succeed(app, stay.paymentId, 300, '2020-03-05T10:00:00Z')).toBe(200);

    expect(await statement(app, owner, '2020-03-01', '2020-04-01')).toEqual({
      currency: 'EUR',
      lines: [
        { at: '2020-03-05T10:00:00.000Z', type: 'charge', bookingId: stay.id, amount: stay.total },
        { at: '2020-03-05T10:00:00.000Z', type: 'fee', bookingId: stay.id, amount: -300 },
      ],
      balance: stay.total - 300,
    });
  });

  it('is oldest first by when the provider said each happened, not by when it was asked for; a fee of nothing is not listed', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const first = await paidStay(app, provider, owner, guest, 10);
    const second = await paidStay(app, provider, owner, guest, 20);

    // The first one asked for is the later one the provider settles; it is delivered after the other.
    expect(await succeed(app, first.paymentId, 0, '2020-03-10T08:00:00Z')).toBe(200);
    expect(await succeed(app, second.paymentId, 0, '2020-03-02T08:00:00Z')).toBe(200);

    const body = await statement(app, owner, '2020-03-01', '2020-04-01');
    expect(body.lines).toEqual([
      { at: '2020-03-02T08:00:00.000Z', type: 'charge', bookingId: second.id, amount: second.total },
      { at: '2020-03-10T08:00:00.000Z', type: 'charge', bookingId: first.id, amount: first.total },
    ]);
    expect(body.balance).toBe(first.total + second.total);
  });

  it('lists a refund, negative, once the provider says it succeeded; one still pending is not listed', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId, 0, '2020-03-05T10:00:00Z')).toBe(200);

    await hostRefund(app, provider, stay.id, owner, 1000);
    expect((await statement(app, owner, '2020-03-01', '2020-04-01')).lines).toEqual([
      { at: '2020-03-05T10:00:00.000Z', type: 'charge', bookingId: stay.id, amount: stay.total },
    ]);

    const refund = provider.refunds.get('re_1')!;
    expect(
      await deliver(
        app,
        'refund.succeeded',
        { id: refund.id, payment: stay.paymentId, amount: 1000, status: 'succeeded' },
        '2020-03-12T12:00:00Z',
      ),
    ).toBe(200);

    expect(await statement(app, owner, '2020-03-01', '2020-04-01')).toEqual({
      currency: 'EUR',
      lines: [
        { at: '2020-03-05T10:00:00.000Z', type: 'charge', bookingId: stay.id, amount: stay.total },
        { at: '2020-03-12T12:00:00.000Z', type: 'refund', bookingId: stay.id, amount: -1000 },
      ],
      balance: stay.total - 1000,
    });
  });

  it('lists a payout, negative, once the provider says it was paid; one still pending is not listed', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enableAccount(app, provider, owner);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId, 300, '2020-03-05T10:00:00Z')).toBe(200);
    await until(() => payoutAsks(provider).length === 1);

    expect((await statement(app, owner, '2020-03-01', '2020-04-01')).lines.map(line => line.type)).toEqual([
      'charge',
      'fee',
    ]);

    const payout = [...provider.payouts.values()].at(-1)!;
    expect(await deliver(app, 'payout.paid', { id: payout.id, reference: stay.id }, '2020-03-15T09:00:00Z')).toBe(200);

    expect(await statement(app, owner, '2020-03-01', '2020-04-01')).toEqual({
      currency: 'EUR',
      lines: [
        { at: '2020-03-05T10:00:00.000Z', type: 'charge', bookingId: stay.id, amount: stay.total },
        { at: '2020-03-05T10:00:00.000Z', type: 'fee', bookingId: stay.id, amount: -300 },
        { at: '2020-03-15T09:00:00.000Z', type: 'payout', bookingId: stay.id, amount: -(stay.total - 300) },
      ],
      balance: 0,
    });
  });

  it('covers the days from `from` up to, not including, `to`; the balance counts every line up to the end of the range', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const early = await paidStay(app, provider, owner, guest, 10);
    const last = await paidStay(app, provider, owner, guest, 20);
    const next = await paidStay(app, provider, owner, guest, 30);
    expect(await succeed(app, early.paymentId, 0, '2020-02-20T10:00:00Z')).toBe(200);
    expect(await succeed(app, last.paymentId, 0, '2020-03-31T23:59:59Z')).toBe(200);
    expect(await succeed(app, next.paymentId, 0, '2020-04-01T00:00:00Z')).toBe(200);

    expect(await statement(app, owner, '2020-03-01', '2020-04-01')).toEqual({
      currency: 'EUR',
      lines: [{ at: '2020-03-31T23:59:59.000Z', type: 'charge', bookingId: last.id, amount: last.total }],
      balance: early.total + last.total,
    });
    expect(await statement(app, owner, '2020-04-01', '2020-04-02')).toEqual({
      currency: 'EUR',
      lines: [{ at: '2020-04-01T00:00:00.000Z', type: 'charge', bookingId: next.id, amount: next.total }],
      balance: early.total + last.total + next.total,
    });
    expect(await statement(app, owner, '2020-02-01', '2020-03-01')).toEqual({
      currency: 'EUR',
      lines: [{ at: '2020-02-20T10:00:00.000Z', type: 'charge', bookingId: early.id, amount: early.total }],
      balance: early.total,
    });
  });

  it('shows a host the money of its own bookings only, and nothing to a host without any', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);
    const theirs = await paidStay(app, provider, other, guest);
    expect(await succeed(app, stay.paymentId, 0, '2020-03-05T10:00:00Z')).toBe(200);
    expect(await succeed(app, theirs.paymentId, 0, '2020-03-06T10:00:00Z')).toBe(200);

    expect(await statement(app, owner, '2020-03-01', '2020-04-01')).toEqual({
      currency: 'EUR',
      lines: [{ at: '2020-03-05T10:00:00.000Z', type: 'charge', bookingId: stay.id, amount: stay.total }],
      balance: stay.total,
    });
    const empty = await account(app, 'empty@example.com', ['host']);
    expect(await statement(app, empty, '2020-03-01', '2020-04-01')).toEqual({ currency: 'EUR', lines: [], balance: 0 });
  });

  it('is for a host only (403 for a traveller), and its range must have a night and real dates (400)', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);

    const asTraveller = await send(
      app,
      'GET',
      '/hosts/me/statement?from=2020-03-01&to=2020-04-01',
      undefined,
      guest.token,
    );
    expect(asTraveller.status).toBe(403);
    const sameDay = await send(app, 'GET', '/hosts/me/statement?from=2020-03-01&to=2020-03-01', undefined, owner.token);
    expect(sameDay.status).toBe(400);
    const notADate = await send(
      app,
      'GET',
      '/hosts/me/statement?from=2020-02-30&to=2020-03-01',
      undefined,
      owner.token,
    );
    expect(notADate.status).toBe(400);
  });
});

describe('the statement of a host in a currency', () => {
  it('is in euros when no currency is asked; a currency asked lists its own movements and its own balance, and says so', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const euros = await paidStay(app, provider, owner, guest, 10);
    const pounds = await paidStay(app, provider, owner, guest, 20, 'GBP');
    expect(await succeed(app, euros.paymentId, 300, '2020-03-05T10:00:00Z')).toBe(200);
    expect(await succeed(app, pounds.paymentId, 200, '2020-03-06T10:00:00Z')).toBe(200);

    expect(await statementIn(app, owner, '2020-03-01', '2020-04-01')).toEqual({
      currency: 'EUR',
      lines: [
        { at: '2020-03-05T10:00:00.000Z', type: 'charge', bookingId: euros.id, amount: euros.total },
        { at: '2020-03-05T10:00:00.000Z', type: 'fee', bookingId: euros.id, amount: -300 },
      ],
      balance: euros.total - 300,
    });
    expect(await statementIn(app, owner, '2020-03-01', '2020-04-01', 'GBP')).toEqual({
      currency: 'GBP',
      lines: [
        { at: '2020-03-06T10:00:00.000Z', type: 'charge', bookingId: pounds.id, amount: pounds.total },
        { at: '2020-03-06T10:00:00.000Z', type: 'fee', bookingId: pounds.id, amount: -200 },
      ],
      balance: pounds.total - 200,
    });
    expect(await statementIn(app, owner, '2020-03-01', '2020-04-01', 'CHF')).toEqual({
      currency: 'CHF',
      lines: [],
      balance: 0,
    });
  });

  it('the balance of a currency is what it holds before the end of the range, in that currency only', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const euros = await paidStay(app, provider, owner, guest, 10);
    const pounds = await paidStay(app, provider, owner, guest, 20, 'GBP');
    expect(await succeed(app, euros.paymentId, 0, '2020-02-20T10:00:00Z')).toBe(200);
    expect(await succeed(app, pounds.paymentId, 0, '2020-02-21T10:00:00Z')).toBe(200);

    expect(await statementIn(app, owner, '2020-03-01', '2020-04-01', 'GBP')).toEqual({
      currency: 'GBP',
      lines: [],
      balance: pounds.total,
    });
    expect((await statementIn(app, owner, '2020-03-01', '2020-04-01')).balance).toBe(euros.total);
  });

  it('a currency that is not one of the four is refused (400), a lower-case code included', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);

    for (const currency of ['USD', 'gbp', '']) {
      const response = await send(
        app,
        'GET',
        `/hosts/me/statement?from=2020-03-01&to=2020-04-01&currency=${currency}`,
        undefined,
        owner.token,
      );
      expect(response.status).toBe(400);
    }
  });
});
