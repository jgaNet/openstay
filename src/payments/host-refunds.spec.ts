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
  email: string;
  token: string;
}

interface BookingBody {
  id: string;
  status: string;
  total: number;
  payment: { status: string; amount: number; refunded: number } | null;
  refund?: { amount: number; status: string };
}

interface ListedRefund {
  id: string;
  amount: number;
  reason: string | null;
  by: string | null;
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

/**
 * The payment deadline is long here: a booking must not lapse while a test pays or cancels it. The background work runs every
 * second, so refunds are asked for promptly.
 */
const SETTINGS = { paymentTtlSeconds: 60, jobsIntervalSeconds: 1 };

async function start(provider: FakeProvider): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    paymentProviderUrl: provider.url,
    paymentProviderKey: KEY,
    paymentWebhookSecret: SECRET,
    ...SETTINGS,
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
  return { id, email, token };
}

async function published(app: Application, owner: Account, description = DESCRIPTION): Promise<string> {
  const created = await send(app, 'POST', '/listings', description, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Books a stay of three nights, starting `days` from today, on a listing that books at once. Answers the booking's id. */
async function bookingOf(app: Application, booker: Account, listingId: string, days = 10): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(days), checkOut: daysFromToday(days + 3), guests: 2 },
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

async function cancel(app: Application, id: string, by: Account): Promise<void> {
  expect((await send(app, 'POST', `/bookings/${id}/cancel`, undefined, by.token)).status).toBe(200);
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

const succeed = (app: Application, paymentId: string, fee = 0) =>
  deliver(app, 'payment.succeeded', { id: paymentId, status: 'succeeded', fee });

/** The refund requests the provider received, in order. */
const refundAsks = (provider: FakeProvider): ReceivedRequest[] =>
  provider.requests.filter(request => request.method === 'POST' && request.path === '/refunds');

/** The idempotency key a request was sent with, as text. */
const keyOf = (request: ReceivedRequest) => String(request.headers['idempotency-key']);

/** The amounts the provider was asked to refund, in the order it was asked. */
const askedAmounts = (provider: FakeProvider): number[] =>
  refundAsks(provider).map(request => (request.body as { amount: number }).amount);

/**
 * A stay booked and asked to be paid, with the provider's payment for it, and the host and traveller. The payment is not
 * yet said to have succeeded: each test says so when it means to. The listing is `policy`, and the stay starts `days` from today.
 */
async function paidAt(
  app: Application,
  provider: FakeProvider,
  { days = 10, policy = 'moderate' }: { days?: number; policy?: string } = {},
): Promise<{ id: string; listingId: string; total: number; paymentId: string; traveller: Account; host: Account }> {
  const host = await account(app, 'host@example.com', ['host']);
  const traveller = await account(app, 'traveller@example.com', ['traveller']);
  const listingId = await published(app, host, { ...DESCRIPTION, cancellationPolicy: policy });
  const id = await bookingOf(app, traveller, listingId, days);
  const total = (await read(app, id, traveller)).total;
  const response = await send(app, 'POST', `/bookings/${id}/pay`, undefined, traveller.token);
  expect(response.status).toBe(201);
  const paymentId = [...provider.payments.values()].at(-1)!.id;
  return { id, listingId, total, paymentId, traveller, host };
}

/** A paid stay, the provider's success for its payment said, and so cancelled by its traveller. */
async function paidAndCancelled(
  app: Application,
  provider: FakeProvider,
  options: { days?: number; policy?: string } = {},
) {
  const paid = await paidAt(app, provider, options);
  expect(await succeed(app, paid.paymentId)).toBe(200);
  await cancel(app, paid.id, paid.traveller);
  return paid;
}

/**
 * Makes `member` a `role` of an organisation the `owner` creates, and moves the owner's listing into it, so that the member
 * stands over the listing as a manager or a viewer.
 */
async function organisedWith(app: Application, owner: Account, listingId: string, members: [Account, string][]) {
  const created = await send(app, 'POST', '/organisations', { name: 'Harbour Stays' }, owner.token);
  expect(created.status).toBe(201);
  const organisationId = ((await created.json()) as { id: string }).id;
  for (const [member, role] of members) {
    const added = await send(
      app,
      'POST',
      `/organisations/${organisationId}/members`,
      { email: member.email, role },
      owner.token,
    );
    expect(added.status).toBe(201);
  }
  const moved = await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner.token);
  expect(moved.status).toBe(200);
}

/** The status a host refund request answers: 201 when it is made, or the refusal's status. */
async function attempt(
  app: Application,
  id: string,
  by: Account,
  amount: number,
  reason = 'a broken shower',
): Promise<number> {
  return (await send(app, 'POST', `/bookings/${id}/refunds`, { amount, reason }, by.token)).status;
}

/** A host refund made, answering its id. */
async function hostRefund(app: Application, id: string, by: Account, amount: number, reason = 'a broken shower') {
  const response = await send(app, 'POST', `/bookings/${id}/refunds`, { amount, reason }, by.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function listed(app: Application, id: string, viewer: Account): Promise<ListedRefund[]> {
  const response = await send(app, 'GET', `/bookings/${id}/refunds`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as ListedRefund[];
}

describe('a refund by the host', () => {
  it('is asked of the provider at once: pending while the provider works on it, refunded once it says so', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, paymentId, traveller, host } = await paidAt(app, provider);
    expect(await succeed(app, paymentId)).toBe(200);

    const refund = await hostRefund(app, id, host, 1000, 'a broken shower');
    await until(() => refundAsks(provider).length === 1);
    expect(refundAsks(provider)[0].body).toEqual({ payment: paymentId, amount: 1000, reference: id, currency: 'EUR' });
    expect(await listed(app, id, traveller)).toEqual([
      {
        id: refund,
        amount: 1000,
        currency: 'EUR',
        reason: 'a broken shower',
        by: host.id,
        status: 'pending',
        at: expect.any(String),
      },
    ]);

    const providerRefund = provider.refunds.get('re_1')!;
    expect(
      await deliver(app, 'refund.succeeded', {
        id: providerRefund.id,
        payment: paymentId,
        amount: 1000,
        status: 'succeeded',
      }),
    ).toBe(200);
    expect((await listed(app, id, traveller))[0].status).toBe('refunded');
    expect((await read(app, id, traveller)).payment).toEqual(
      expect.objectContaining({ status: 'paid', refunded: 1000 }),
    );
  });

  it('is any amount of at least 1 cent, with a reason of 1 to 200 characters', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, paymentId, host } = await paidAt(app, provider);
    expect(await succeed(app, paymentId)).toBe(200);

    const refused = [
      { amount: 0, reason: 'a broken shower' },
      { amount: -100, reason: 'a broken shower' },
      { amount: 1.5, reason: 'a broken shower' },
      { amount: '100', reason: 'a broken shower' },
      { amount: 100 },
      { amount: 100, reason: '' },
      { amount: 100, reason: '   ' },
      { amount: 100, reason: 'x'.repeat(201) },
    ];
    for (const body of refused) {
      const response = await send(app, 'POST', `/bookings/${id}/refunds`, body, host.token);
      expect([body, response.status]).toEqual([body, 400]);
    }
    expect(await attempt(app, id, host, 1, 'x')).toBe(201);
    expect(await attempt(app, id, host, 1, 'x'.repeat(200))).toBe(201);
    expect(await listed(app, id, host)).toHaveLength(2);
  });

  it('is refused (409) on a booking with nothing paid, whatever the amount', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const host = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const id = await bookingOf(app, traveller, await published(app, host));

    expect(await attempt(app, id, host, 1)).toBe(409);
    expect(await listed(app, id, traveller)).toEqual([]);
    expect(refundAsks(provider)).toEqual([]);
  });

  it('is made by the host of the listing or a manager of its organisation: a viewer or a traveller is refused (403), a stranger is not shown the booking (404)', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, listingId, paymentId, traveller, host } = await paidAt(app, provider);
    expect(await succeed(app, paymentId)).toBe(200);
    const manager = await account(app, 'manager@example.com', ['host']);
    const viewer = await account(app, 'viewer@example.com', ['host']);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    await organisedWith(app, host, listingId, [
      [manager, 'manager'],
      [viewer, 'viewer'],
    ]);

    expect(await attempt(app, id, traveller, 100)).toBe(403);
    expect(await attempt(app, id, viewer, 100)).toBe(403);
    expect(await attempt(app, id, stranger, 100)).toBe(404);
    const refund = await hostRefund(app, id, manager, 100, 'a day lost to a storm');
    expect(await listed(app, id, traveller)).toEqual([
      expect.objectContaining({ id: refund, by: manager.id, amount: 100 }),
    ]);
  });

  it('is refused (409) on a server with no payment provider, which could never ask it: nothing is kept', async () => {
    const provider = await providerAt();
    const withProvider = await start(provider);
    const { id, paymentId, traveller, host } = await paidAt(withProvider, provider);
    expect(await succeed(withProvider, paymentId)).toBe(200);
    // A second server on the same database, with no provider configured, as the same database may be shared with one.
    const withoutProvider = await createApplication({ databaseUrl, jobsIntervalSeconds: 60 });
    await withoutProvider.start(0);
    started.push(withoutProvider);

    expect(await attempt(withoutProvider, id, host, 100)).toBe(409);
    expect(await listed(withoutProvider, id, traveller)).toEqual([]);
    // The same request is made by the server that has the provider.
    await hostRefund(withProvider, id, host, 100);
  });

  it('is never more than was paid together with the refunds already made', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, total, paymentId, host } = await paidAt(app, provider);
    expect(await succeed(app, paymentId)).toBe(200);

    await hostRefund(app, id, host, total - 1000);
    expect(await attempt(app, id, host, 1001)).toBe(409);
    await hostRefund(app, id, host, 1000);
    expect(await attempt(app, id, host, 1)).toBe(409);
    await until(() => refundAsks(provider).length === 2);
    expect(askedAmounts(provider).sort((a, b) => a - b)).toEqual([1000, total - 1000].sort((a, b) => a - b));
  });

  it('of two made at the same moment that together would exceed what was paid, the second is refused', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, total, paymentId, traveller, host } = await paidAt(app, provider);
    expect(await succeed(app, paymentId)).toBe(200);

    const answers = await Promise.all([await attempt(app, id, host, total), await attempt(app, id, host, total)]);
    expect(answers.sort()).toEqual([201, 409]);
    expect(await listed(app, id, traveller)).toHaveLength(1);
  });

  it('counts what a cancellation still owes back: a host refund may not take it, and the cancellation is refunded in full', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, total, paymentId, traveller, host } = await paidAndCancelled(app, provider, { policy: 'strict' });
    expect(await succeed(app, paymentId)).toBe(200);
    const owed = (await read(app, id, traveller)).refund!.amount;
    expect(owed).toBeLessThan(total);
    await until(() => refundAsks(provider).length === 1);

    expect(await attempt(app, id, host, total - owed + 1)).toBe(409);
    await hostRefund(app, id, host, total - owed);
    await until(() => refundAsks(provider).length === 2);
    expect(askedAmounts(provider).sort((a, b) => a - b)).toEqual([owed, total - owed].sort((a, b) => a - b));
  });

  it('a refund the provider refuses is asked again with the same key, until the provider accepts it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, paymentId, traveller, host } = await paidAt(app, provider);
    expect(await succeed(app, paymentId)).toBe(200);

    provider.mode = 'down';
    await hostRefund(app, id, host, 1000, 'a day lost to a storm');
    await until(() => refundAsks(provider).length >= 1);
    provider.mode = 'ok';
    await until(() => provider.refunds.size === 1);

    expect(new Set(refundAsks(provider).map(keyOf)).size).toBe(1);
    expect((await listed(app, id, traveller))[0].status).toBe('pending');
  });

  it('a refund the provider reports failed is asked again at once, as a new refund of the same amount, reason and account', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, paymentId, traveller, host } = await paidAt(app, provider);
    expect(await succeed(app, paymentId)).toBe(200);

    await hostRefund(app, id, host, 1000, 'a broken shower');
    await until(() => refundAsks(provider).length === 1);
    const refund = provider.refunds.get('re_1')!;
    refund.status = 'failed';
    expect(await deliver(app, 'refund.failed', { id: refund.id, payment: paymentId, status: 'failed' })).toBe(200);

    await until(() => provider.refunds.size === 2);
    expect(provider.refunds.get('re_2')).toEqual(
      expect.objectContaining({ amount: 1000, reference: id, status: 'pending' }),
    );
    expect(keyOf(refundAsks(provider)[1])).not.toBe(keyOf(refundAsks(provider)[0]));
    expect((await listed(app, id, traveller)).map(r => [r.amount, r.reason, r.by, r.status])).toEqual([
      [1000, 'a broken shower', host.id, 'failed'],
      [1000, 'a broken shower', host.id, 'pending'],
    ]);
  });

  it('is listed with the cancellation’s refund, oldest first: the cancellation’s has no by and no reason, the host’s the account that refunded it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, paymentId, traveller, host } = await paidAndCancelled(app, provider, { policy: 'strict' });
    expect(await succeed(app, paymentId)).toBe(200);
    await until(() => refundAsks(provider).length === 1);
    const owed = (await read(app, id, traveller)).refund!.amount;

    const refund = await hostRefund(app, id, host, 500, 'a day lost to a storm');
    await until(() => refundAsks(provider).length === 2);
    expect(await listed(app, id, traveller)).toEqual([
      {
        id: expect.any(String),
        amount: owed,
        currency: 'EUR',
        reason: null,
        by: null,
        status: 'pending',
        at: expect.any(String),
      },
      {
        currency: 'EUR',
        id: refund,
        amount: 500,
        reason: 'a day lost to a storm',
        by: host.id,
        status: 'pending',
        at: expect.any(String),
      },
    ]);

    await deliver(app, 'refund.succeeded', { id: 're_1', payment: paymentId, amount: owed, status: 'succeeded' });
    await deliver(app, 'refund.succeeded', { id: 're_2', payment: paymentId, amount: 500, status: 'succeeded' });
    expect((await listed(app, id, traveller)).map(r => r.status)).toEqual(['refunded', 'refunded']);
  });

  it('is listed to the traveller, the host, a manager and a viewer, and to no one else', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, listingId, paymentId, traveller, host } = await paidAt(app, provider);
    expect(await succeed(app, paymentId)).toBe(200);
    const manager = await account(app, 'manager@example.com', ['host']);
    const viewer = await account(app, 'viewer@example.com', ['host']);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    await organisedWith(app, host, listingId, [
      [manager, 'manager'],
      [viewer, 'viewer'],
    ]);
    await hostRefund(app, id, manager, 100);

    for (const reader of [traveller, host, manager, viewer]) {
      expect(await listed(app, id, reader)).toHaveLength(1);
    }
    expect((await send(app, 'GET', `/bookings/${id}/refunds`, undefined, stranger.token)).status).toBe(404);
    expect((await send(app, 'GET', `/bookings/${id}/refunds`)).status).toBe(401);
    expect((await send(app, 'GET', '/bookings/nope/refunds', undefined, host.token)).status).toBe(404);
  });
});
