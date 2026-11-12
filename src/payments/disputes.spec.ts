import { createHmac } from 'node:crypto';
import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';
import { FakeProvider, ReceivedRequest, startFakeProvider } from './fake-provider';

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

interface PaymentBody {
  status: string;
  disputed: boolean;
  dispute?: { outcome: string };
}

interface BookingBody {
  id: string;
  total: number;
  payment: PaymentBody | null;
}

interface StatementBody {
  currency: string;
  lines: { at: string; type: string; bookingId: string; amount: number }[];
  balance: number;
}

interface PayoutBody {
  id: string;
  amount: number;
  status: string;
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

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

/** Waits until `check` holds, looking again every 25 milliseconds; fails after five seconds. */
async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('the condition did not hold in time');
    await pause(25);
  }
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

async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** A three-night stay of the listing from today, booked by the traveller and paid. The provider's payment is the last one it made. */
async function paidStay(
  app: Application,
  provider: FakeProvider,
  owner: Account,
  guest: Account,
): Promise<{ id: string; total: number; paymentId: string }> {
  const listingId = await published(app, owner);
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(0), checkOut: daysFromToday(3), guests: 2 },
    guest.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const booked = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
  expect(booked.status).toBe(201);
  const id = ((await booked.json()) as { id: string }).id;
  const total = ((await (await send(app, 'GET', `/bookings/${id}`, undefined, guest.token)).json()) as BookingBody)
    .total;
  expect((await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token)).status).toBe(201);
  const paymentId = [...provider.payments.values()].at(-1)!.id;
  return { id, total, paymentId };
}

/** The host opens its payout account at the provider, and the provider enables it by its webhook. */
async function enabledAccount(app: Application, provider: FakeProvider, owner: Account): Promise<void> {
  const opened = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);
  expect(opened.status).toBe(201);
  const accountId = ((await opened.json()) as { id: string }).id;
  provider.setStatus(accountId, 'enabled');
  expect(await deliver(app, 'account.updated', { id: accountId, status: 'enabled' })).toBe(200);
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

const succeed = (app: Application, paymentId: string) =>
  deliver(app, 'payment.succeeded', { id: paymentId, status: 'succeeded', fee: 0 });

const created = (app: Application, paymentId: string, amount: number, id = 'dp_1') =>
  deliver(app, 'dispute.created', { id, payment: paymentId, amount });

const closed = (app: Application, paymentId: string, amount: number, outcome: string, id = 'dp_1') =>
  deliver(app, 'dispute.closed', { id, payment: paymentId, amount, outcome });

/** The payout requests the provider received, in order. */
const payoutAsks = (provider: FakeProvider): ReceivedRequest[] =>
  provider.requests.filter(request => request.method === 'POST' && request.path === '/payouts');

async function read(app: Application, id: string, viewer: Account): Promise<BookingBody> {
  const response = await send(app, 'GET', `/bookings/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as BookingBody;
}

async function payouts(app: Application, host: Account): Promise<PayoutBody[]> {
  const response = await send(app, 'GET', '/hosts/me/payouts', undefined, host.token);
  expect(response.status).toBe(200);
  return (await response.json()) as PayoutBody[];
}

/** The host's statement over the days around today, which every webhook of these tests is dated within. */
async function statement(app: Application, host: Account): Promise<StatementBody> {
  const response = await send(
    app,
    'GET',
    `/hosts/me/statement?from=${daysFromToday(-1)}&to=${daysFromToday(2)}`,
    undefined,
    host.token,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as StatementBody;
}

describe('a dispute of a payment', () => {
  it('reads disputed while it is open, and holds the payout: none is made while it is open', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);

    expect(await succeed(app, stay.paymentId)).toBe(200);
    expect(await created(app, stay.paymentId, stay.total)).toBe(200);

    expect((await read(app, stay.id, guest)).payment).toMatchObject({ status: 'paid', disputed: true });
    expect((await read(app, stay.id, guest)).payment).not.toHaveProperty('dispute');
    await enabledAccount(app, provider, owner);
    await pause(1200);
    expect(payoutAsks(provider)).toHaveLength(0);
    expect(await payouts(app, owner)).toEqual([]);
  });

  it('closed won: the payout goes ahead as before, and the payment reads not disputed, with the outcome', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    expect(await created(app, stay.paymentId, stay.total)).toBe(200);

    expect(await closed(app, stay.paymentId, stay.total, 'won')).toBe(200);
    await enabledAccount(app, provider, owner);

    expect((await read(app, stay.id, guest)).payment).toMatchObject({
      status: 'paid',
      disputed: false,
      transfer: null,
      dispute: { outcome: 'won' },
    });
    await until(() => payoutAsks(provider).length === 1);
    expect(payoutAsks(provider)[0].body).toEqual({
      currency: 'EUR',
      account: expect.any(String),
      amount: stay.total,
      reference: stay.id,
    });
  });

  it('closed lost before any payout: the host is paid nothing for the booking, and the statement takes the amount back', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    expect(await created(app, stay.paymentId, stay.total)).toBe(200);
    expect(await closed(app, stay.paymentId, stay.total, 'lost')).toBe(200);

    expect((await read(app, stay.id, guest)).payment).toMatchObject({
      disputed: false,
      transfer: null,
      dispute: { outcome: 'lost' },
    });
    await enabledAccount(app, provider, owner);
    await pause(1200);
    expect(payoutAsks(provider)).toHaveLength(0);
    expect(await payouts(app, owner)).toEqual([]);
    expect(await statement(app, owner)).toEqual({
      currency: 'EUR',
      lines: [
        { at: expect.any(String), type: 'charge', bookingId: stay.id, amount: stay.total },
        { at: expect.any(String), type: 'dispute', bookingId: stay.id, amount: -stay.total },
      ],
      balance: 0,
    });
  });

  it('on a booking already paid out changes no payout; lost, it still shows on the statement', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enabledAccount(app, provider, owner);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
    const payout = [...provider.payouts.values()].at(-1)!;
    expect(await deliver(app, 'payout.paid', { id: payout.id, reference: stay.id })).toBe(200);

    expect(await created(app, stay.paymentId, stay.total)).toBe(200);
    expect(await closed(app, stay.paymentId, stay.total, 'lost')).toBe(200);

    expect(await payouts(app, owner)).toEqual([
      {
        id: expect.any(String),
        bookingIds: [stay.id],
        amount: stay.total,
        currency: 'EUR',
        status: 'paid',
        at: expect.any(String),
      },
    ]);
    expect(payoutAsks(provider)).toHaveLength(1);
    const body = await statement(app, owner);
    expect(body.lines.map(line => line.type)).toEqual(['charge', 'payout', 'dispute']);
    expect(body.balance).toBe(-stay.total);
  });

  it('closed won on a booking already paid out is listed on no statement line', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enabledAccount(app, provider, owner);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
    expect(await created(app, stay.paymentId, stay.total)).toBe(200);
    expect(await closed(app, stay.paymentId, stay.total, 'won')).toBe(200);

    expect(payoutAsks(provider)).toHaveLength(1);
    expect((await statement(app, owner)).lines.map(line => line.type)).toEqual(['charge']);
  });

  it('whose close arrives before its creation is closed, and the creation does not reopen it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);

    expect(await closed(app, stay.paymentId, stay.total, 'won')).toBe(200);
    expect(await created(app, stay.paymentId, stay.total)).toBe(200);
    await enabledAccount(app, provider, owner);

    expect((await read(app, stay.id, guest)).payment).toMatchObject({
      disputed: false,
      transfer: null,
      dispute: { outcome: 'won' },
    });
    await until(() => payoutAsks(provider).length === 1);
  });

  it('a dispute of a payment OpenStay does not hold changes nothing', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);

    expect(await created(app, 'pay_unknown', stay.total)).toBe(200);

    expect((await read(app, stay.id, guest)).payment).toMatchObject({ status: 'paid', disputed: false });
    expect((await read(app, stay.id, guest)).payment).not.toHaveProperty('dispute');
  });

  it('a dispute event that does not name its dispute, payment and amount is refused, and changes nothing', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);

    expect(await deliver(app, 'dispute.created', { id: 'dp_1', payment: stay.paymentId })).toBe(400);
    expect(await deliver(app, 'dispute.created', { id: 'dp_1', payment: stay.paymentId, amount: 0 })).toBe(400);
    expect(await deliver(app, 'dispute.closed', { id: 'dp_1', payment: stay.paymentId, amount: stay.total })).toBe(400);
    expect(
      await deliver(app, 'dispute.closed', {
        id: 'dp_1',
        payment: stay.paymentId,
        amount: stay.total,
        outcome: 'maybe',
      }),
    ).toBe(400);

    expect((await read(app, stay.id, guest)).payment).toMatchObject({ disputed: false });
    expect((await read(app, stay.id, guest)).payment).not.toHaveProperty('dispute');
  });

  it('a dispute event delivered twice changes things once', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enabledAccount(app, provider, owner);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    const body = JSON.stringify({
      id: 'evt_dispute_once',
      type: 'dispute.closed',
      created: nowSeconds(),
      data: { id: 'dp_1', payment: stay.paymentId, amount: stay.total, outcome: 'lost' },
    });
    const post = () =>
      fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, { method: 'POST', headers: signed(body), body });

    expect((await post()).status).toBe(200);
    expect((await post()).status).toBe(200);

    expect((await statement(app, owner)).lines.filter(line => line.type === 'dispute')).toHaveLength(1);
  });
});
