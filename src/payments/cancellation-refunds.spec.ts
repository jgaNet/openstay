import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication, Application } from '../app';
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

interface BookingBody {
  id: string;
  status: string;
  total: number;
  payment: { status: string; amount: number; refunded: number } | null;
  refund?: { amount: number; status: string };
}

let directory: string;
const started: Application[] = [];
const providers: FakeProvider[] = [];
const savedEnvironment: Record<string, string | undefined> = {};

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-cancel-refunds-'));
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
 * The payment deadline is long here: a booking must not lapse while a test cancels it or lets its payment succeed. The
 * background work runs every second, so refunds are asked for promptly.
 */
const SETTINGS = { paymentTtlSeconds: 60, jobsIntervalSeconds: 1 };

async function start(provider: FakeProvider): Promise<Application> {
  const app = await createApplication({
    databasePath: databasePath(),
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

/**
 * A stay booked and asked to be paid, with the provider's payment for it, and the host and traveller. The payment is not
 * yet said to have succeeded: each test says so when it means to. The listing is `policy`, and the stay starts `days` from today.
 */
async function paidAt(
  app: Application,
  provider: FakeProvider,
  { days = 10, policy = 'moderate' }: { days?: number; policy?: string } = {},
): Promise<{ id: string; total: number; paymentId: string; traveller: Account; host: Account }> {
  const host = await account(app, 'host@example.com', ['host']);
  const traveller = await account(app, 'traveller@example.com', ['traveller']);
  const listingId = await published(app, host, { ...DESCRIPTION, cancellationPolicy: policy });
  const id = await bookingOf(app, traveller, listingId, days);
  const total = (await read(app, id, traveller)).total;
  const response = await send(app, 'POST', `/bookings/${id}/pay`, undefined, traveller.token);
  expect(response.status).toBe(201);
  const paymentId = [...provider.payments.values()].at(-1)!.id;
  return { id, total, paymentId, traveller, host };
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

describe('a paid booking that is cancelled', () => {
  it('is refunded what its cancellation left refundable, asked of the provider with the booking as the reference', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, total, paymentId, traveller } = await paidAndCancelled(app, provider);

    await until(() => refundAsks(provider).length === 1);
    expect(refundAsks(provider)[0].body).toEqual({ payment: paymentId, amount: total, reference: id });
    expect(keyOf(refundAsks(provider)[0])).toMatch(/.+/);

    // Asked, and the provider is working on it: pending, not yet refunded, and the booking stays cancelled.
    const booking = await read(app, id, traveller);
    expect(booking.status).toBe('cancelled');
    expect(booking.refund).toEqual({ amount: total, status: 'pending' });
    expect(booking.payment).toEqual(expect.objectContaining({ status: 'paid', refunded: 0 }));
  });

  it('reads refunded only once the provider says refund.succeeded, and the payment then reads what was refunded', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, total, paymentId, traveller } = await paidAndCancelled(app, provider);
    await until(() => refundAsks(provider).length === 1);
    const refund = provider.refunds.get('re_1')!;

    // The provider has the refund under way, but has not said so: still pending.
    await pause(1200);
    expect((await read(app, id, traveller)).refund).toEqual({ amount: total, status: 'pending' });

    expect(
      await deliver(app, 'refund.succeeded', { id: refund.id, payment: paymentId, amount: total, status: 'succeeded' }),
    ).toBe(200);
    const booking = await read(app, id, traveller);
    expect(booking.status).toBe('cancelled');
    expect(booking.refund).toEqual({ amount: total, status: 'refunded' });
    expect(booking.payment).toEqual(expect.objectContaining({ status: 'paid', refunded: total }));

    // Refunded is final: the refund is not asked again.
    await pause(1500);
    expect(refundAsks(provider).length).toBe(1);
  });

  it('a traveller cancellation refunds only the part its policy gives back', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    // Three days before check-in on a moderate policy: half of the rest of the total, and nothing of it is tax.
    const paid = await paidAndCancelled(app, provider, { days: 3 });
    const expected = Math.floor(paid.total / 2);

    await until(() => refundAsks(provider).length === 1);
    expect(refundAsks(provider)[0].body).toEqual({ payment: paid.paymentId, amount: expected, reference: paid.id });
    expect((await read(app, paid.id, paid.traveller)).refund).toEqual({ amount: expected, status: 'pending' });
  });

  it('a host cancellation refunds the whole total, whatever the policy and the days', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const paid = await paidAt(app, provider, { days: 3 });
    expect(await succeed(app, paid.paymentId)).toBe(200);
    await cancel(app, paid.id, paid.host);

    await until(() => refundAsks(provider).length === 1);
    expect(refundAsks(provider)[0].body).toEqual({ payment: paid.paymentId, amount: paid.total, reference: paid.id });
  });

  it('a refund the provider refuses is asked again with the same key, until the provider accepts it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const paid = await paidAt(app, provider);
    expect(await succeed(app, paid.paymentId)).toBe(200);
    // The provider refuses every refund from here on: the cancellation is kept, and the refund asked again and again.
    provider.mode = 'down';
    await cancel(app, paid.id, paid.traveller);
    const { id, total, traveller, paymentId } = paid;
    await until(() => refundAsks(provider).length >= 2);
    expect(provider.refunds.size).toBe(0);
    expect((await read(app, id, traveller)).refund?.status).toBe('pending');

    provider.mode = 'ok';
    await until(() => provider.refunds.size === 1);
    expect(new Set(refundAsks(provider).map(keyOf)).size).toBe(1);
    expect(provider.refunds.get('re_1')).toEqual(
      expect.objectContaining({ payment: paymentId, amount: total, reference: id }),
    );
  });

  it('a refund the provider reports failed is asked again, as a new refund', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, total, traveller, paymentId } = await paidAndCancelled(app, provider);
    await until(() => refundAsks(provider).length === 1);

    const refund = provider.refunds.get('re_1')!;
    refund.status = 'failed';
    expect(await deliver(app, 'refund.failed', { id: refund.id, payment: paymentId, status: 'failed' })).toBe(200);

    await until(() => provider.refunds.size === 2);
    expect(keyOf(refundAsks(provider)[1])).not.toBe(keyOf(refundAsks(provider)[0]));
    expect(provider.refunds.get('re_2')).toEqual(expect.objectContaining({ amount: total, status: 'pending' }));
    expect((await read(app, id, traveller)).refund).toEqual({ amount: total, status: 'pending' });
  });

  it('a refund still waiting to be asked when the application restarts is asked for after the restart', async () => {
    const provider = await providerAt();
    const first = await start(provider);
    const paid = await paidAt(first, provider);
    expect(await succeed(first, paid.paymentId)).toBe(200);
    // The provider refuses the refund, and the application stops with it still waiting.
    provider.mode = 'down';
    await cancel(first, paid.id, paid.traveller);
    await until(() => refundAsks(provider).length >= 1);
    await first.stop();
    started.splice(started.indexOf(first), 1);

    provider.mode = 'ok';
    const restarted = await start(provider);
    await until(() => provider.refunds.size === 1);
    expect(provider.refunds.get('re_1')!.payment).toBe(paid.paymentId);
    expect((await read(restarted, paid.id, paid.traveller)).refund).toEqual({ amount: paid.total, status: 'pending' });
  });

  it('a payment that succeeds after its booking was cancelled is refunded what was refundable', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    // The traveller paid, then the booking was cancelled while the payment was still under way at the provider.
    const paid = await paidAt(app, provider);
    await cancel(app, paid.id, paid.traveller);
    expect(refundAsks(provider)).toEqual([]);

    expect(await succeed(app, paid.paymentId)).toBe(200);
    await until(() => refundAsks(provider).length === 1);
    expect(refundAsks(provider)[0].body).toEqual({ payment: paid.paymentId, amount: paid.total, reference: paid.id });
  });

  it('is not asked again once the provider says it succeeded, and is not refunded twice', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, total, traveller, paymentId } = await paidAndCancelled(app, provider);
    await until(() => refundAsks(provider).length === 1);
    expect(
      await deliver(app, 'refund.succeeded', {
        id: 're_1',
        payment: paymentId,
        amount: total,
        status: 'succeeded',
      }),
    ).toBe(200);

    await pause(1500);
    expect(refundAsks(provider).length).toBe(1);
    expect((await read(app, id, traveller)).refund).toEqual({ amount: total, status: 'refunded' });
  });
});

describe('a cancelled booking with nothing to send back', () => {
  it('an unpaid cancelled booking is never asked of the provider, and its refund reads as the cancellation left it: owed', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const host = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const id = await bookingOf(app, traveller, await published(app, host), 10);
    const total = (await read(app, id, traveller)).total;
    await cancel(app, id, traveller);

    await pause(1500);
    expect(refundAsks(provider)).toEqual([]);
    const booking = await read(app, id, traveller);
    expect(booking.status).toBe('cancelled');
    expect(booking.refund).toEqual({ amount: total, status: 'owed' });
    expect(booking.payment).toBeNull();
  });

  it('a refundable amount of zero sends nothing, and is owed nothing', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    // Strict, three days before check-in: nothing of the rest comes back, and there is no tourist tax to give back.
    const paid = await paidAndCancelled(app, provider, { days: 3, policy: 'strict' });

    await pause(1500);
    expect(refundAsks(provider)).toEqual([]);
    expect((await read(app, paid.id, paid.traveller)).refund).toEqual({ amount: 0, status: 'owed' });
  });
});
