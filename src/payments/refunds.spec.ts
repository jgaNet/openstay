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
  payment: { status: string } | null;
}

let directory: string;
const started: Application[] = [];
const providers: FakeProvider[] = [];
const savedEnvironment: Record<string, string | undefined> = {};

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-refunds-'));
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

/** The payment and jobs settings every server here runs with: a one-second deadline, and background work every second. */
const SETTINGS = { paymentTtlSeconds: 1, jobsIntervalSeconds: 1 };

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

async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Books a stay of the listing (instant booking), answering the booking's id. */
async function bookingOf(app: Application, booker: Account, listingId: string): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(10), checkOut: daysFromToday(13), guests: 2 },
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

/** A booking of the traveller, asked to be paid: the booking and the provider's payment id for it. */
async function paidAt(
  app: Application,
  provider: FakeProvider,
): Promise<{ id: string; total: number; paymentId: string; guest: Account }> {
  const owner = await account(app, 'host@example.com', ['host']);
  const guest = await account(app, 'traveller@example.com', ['traveller']);
  const id = await bookingOf(app, guest, await published(app, owner));
  const total = (await read(app, id, guest)).total;
  const response = await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token);
  expect(response.status).toBe(201);
  const paymentId = [...provider.payments.values()].at(-1)!.id;
  return { id, total, paymentId, guest };
}

describe('a payment that succeeds after its booking lapsed', () => {
  it('is refunded in full: the provider is asked for the whole payment, with the booking as the reference', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, total, paymentId, guest } = await paidAt(app, provider);

    // The deadline passes while the payment is still under way at the provider; then the provider says it succeeded.
    await pause(1200);
    expect(await succeed(app, paymentId, 40)).toBe(200);

    await until(() => refundAsks(provider).length === 1);
    expect(refundAsks(provider)[0].body).toEqual({ payment: paymentId, amount: total, reference: id });
    expect(keyOf(refundAsks(provider)[0])).toMatch(/.+/);
    // The booking stays lapsed, and owes nothing.
    // The payment reads as paid, as the provider says, with its fee: the booking is lapsed, and the payment refunded.
    const booking = await read(app, id, guest);
    expect(booking.status).toBe('lapsed');
    expect(booking.payment?.status).toBe('paid');
  });

  it('a refund the provider refuses is asked again with the same key, until the provider accepts it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { paymentId } = await paidAt(app, provider);

    await pause(1200);
    provider.mode = 'down';
    expect(await succeed(app, paymentId)).toBe(200);
    await until(() => refundAsks(provider).length >= 2);
    expect(provider.refunds.size).toBe(0);

    provider.mode = 'ok';
    await until(() => provider.refunds.size === 1);
    const keys = new Set(refundAsks(provider).map(keyOf));
    expect(keys.size).toBe(1);
  });

  it('a refund whose answer was lost is asked again with the same key, and the provider makes it once', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { paymentId } = await paidAt(app, provider);

    await pause(1200);
    // The provider opens the refund, then fails to answer: OpenStay asks again, and gets the first answer.
    provider.mode = 'opened-then-down';
    expect(await succeed(app, paymentId)).toBe(200);
    await until(() => refundAsks(provider).length >= 2);
    provider.mode = 'ok';

    // Answered, so it is no longer asked: the count stays where it is.
    const asked = refundAsks(provider).length;
    await pause(1500);
    expect(refundAsks(provider).length).toBe(asked);
    expect(provider.refunds.size).toBe(1);
    expect(new Set(refundAsks(provider).map(keyOf)).size).toBe(1);
  });

  it('a refund the provider reports succeeded is done, and is not asked again', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { paymentId } = await paidAt(app, provider);

    await pause(1200);
    expect(await succeed(app, paymentId)).toBe(200);
    await until(() => refundAsks(provider).length === 1);
    const refund = provider.refunds.get('re_1')!;
    expect(
      await deliver(app, 'refund.succeeded', {
        id: refund.id,
        payment: paymentId,
        amount: refund.amount,
        status: 'succeeded',
      }),
    ).toBe(200);

    await pause(1500);
    expect(refundAsks(provider).length).toBe(1);
  });

  it('a refund the provider reports failed is asked again, as a new refund', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { paymentId } = await paidAt(app, provider);

    await pause(1200);
    expect(await succeed(app, paymentId)).toBe(200);
    await until(() => refundAsks(provider).length === 1);
    // The provider gave up on the refund: it is failed there, and reported so.
    const refund = provider.refunds.get('re_1')!;
    refund.status = 'failed';
    expect(await deliver(app, 'refund.failed', { id: refund.id, payment: paymentId, status: 'failed' })).toBe(200);

    await until(() => refundAsks(provider).length === 2);
    await until(() => provider.refunds.size === 2);
    expect(keyOf(refundAsks(provider)[1])).not.toBe(keyOf(refundAsks(provider)[0]));
    expect(provider.refunds.get('re_2')!.status).toBe('pending');
  });

  it('a refund still opening when the application restarts is asked for after the restart', async () => {
    const provider = await providerAt();
    const first = await start(provider);
    const { paymentId } = await paidAt(first, provider);

    await pause(1200);
    provider.mode = 'down';
    expect(await succeed(first, paymentId)).toBe(200);
    await until(() => refundAsks(provider).length >= 1);
    await first.stop();
    started.splice(started.indexOf(first), 1);

    provider.mode = 'ok';
    await start(provider);
    await until(() => provider.refunds.size === 1);
  });
});

describe('a payment that succeeds in time', () => {
  it('is not refunded, and the booking is paid', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { id, paymentId, guest } = await paidAt(app, provider);

    expect(await succeed(app, paymentId, 40)).toBe(200);
    await pause(1500);
    expect(refundAsks(provider)).toEqual([]);
    expect((await read(app, id, guest)).status).toBe('confirmed');
  });
});

describe('the provider’s refund events', () => {
  it('a refund event that does not name its refund and its payment is refused (400) and changes nothing', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const { paymentId } = await paidAt(app, provider);

    expect(await deliver(app, 'refund.succeeded', { payment: paymentId, status: 'succeeded' })).toBe(400);
    expect(await deliver(app, 'refund.failed', { id: 're_1', status: 'failed' })).toBe(400);
  });

  it('a refund event about a refund OpenStay does not hold is answered 2xx and changes nothing', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    await paidAt(app, provider);

    expect(await deliver(app, 'refund.succeeded', { id: 're_99', payment: 'pay_99', status: 'succeeded' })).toBe(200);
    expect(await deliver(app, 'refund.failed', { id: 're_99', payment: 'pay_99', status: 'failed' })).toBe(200);
    expect(refundAsks(provider)).toEqual([]);
  });
});
