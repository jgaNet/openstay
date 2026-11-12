import { createHmac } from 'node:crypto';
import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';
import { FakeProvider, startFakeProvider } from '../payments/fake-provider';

const PASSWORD = 'correct horse';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const DAY_MS = 86_400_000;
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

interface ReceiptBody {
  number: number;
  kind: string;
  bookingId: string;
  amount: number;
  at: string;
}

let databaseUrl: string;
const started: Application[] = [];
const providers: FakeProvider[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  for (const provider of providers.splice(0)) {
    await provider.close();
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

/** The provider server every app here calls: a one-second deadline and background work every second, for the lapse test. */
async function start(provider: FakeProvider, databaseAt = databaseUrl, settings = {}): Promise<Application> {
  const app = await createApplication({
    databaseUrl: databaseAt,
    paymentProviderUrl: provider.url,
    paymentProviderKey: KEY,
    paymentWebhookSecret: SECRET,
    paymentTtlSeconds: 3600,
    jobsIntervalSeconds: 60,
    ...settings,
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

/** Books a three-night stay of the listing, starting `offset` days from today (instant booking), answering the booking's id. */
async function bookingOf(app: Application, guest: Account, listingId: string, offset: number): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(offset), checkOut: daysFromToday(offset + 3), guests: 2 },
    guest.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** Books a stay and asks the provider for its payment: the booking's id, and the provider's payment id and amount for it. */
async function bookAndPay(
  app: Application,
  provider: FakeProvider,
  guest: Account,
  listingId: string,
  offset: number,
): Promise<{ id: string; paymentId: string; amount: number }> {
  const id = await bookingOf(app, guest, listingId, offset);
  const response = await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token);
  expect(response.status).toBe(201);
  const payment = [...provider.payments.values()].find(candidate => candidate.reference === id)!;
  return { id, paymentId: payment.id, amount: payment.amount };
}

/** A webhook body as the provider sends it: an event with the id, of the type, about the data, created at `created` (unix seconds). */
function eventBody(
  type: string,
  data: object,
  created = nowSeconds(),
  id = `evt_${Math.random().toString(36).slice(2)}`,
) {
  return JSON.stringify({ id, type, created, data });
}

/** The headers the provider sends with a body: its signature over `<t>.<body>`, keyed with the secret. */
function signed(body: string): Record<string, string> {
  const t = nowSeconds();
  const signature = createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex');
  return { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` };
}

async function deliver(app: Application, body: string): Promise<number> {
  const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
    method: 'POST',
    headers: signed(body),
    body,
  });
  return response.status;
}

const succeed = (app: Application, paymentId: string, fee = 0) =>
  deliver(app, eventBody('payment.succeeded', { id: paymentId, status: 'succeeded', fee }));

async function receiptsOf(app: Application, token: string): Promise<ReceiptBody[]> {
  const response = await send(app, 'GET', '/receipts/mine', undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as ReceiptBody[];
}

describe('a payment that succeeds', () => {
  it('is receipted with its number, kind, booking, amount and the time the provider settled it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const { id, paymentId, amount } = await bookAndPay(app, provider, guest, listingId, 10);

    const settled = 1_900_000_000;
    const body = eventBody('payment.succeeded', { id: paymentId, status: 'succeeded', fee: 40 }, settled);
    expect(await deliver(app, body)).toBe(200);

    expect(await receiptsOf(app, guest.token)).toEqual([
      {
        currency: 'EUR',
        number: 1,
        kind: 'payment',
        bookingId: id,
        amount,
        at: new Date(settled * 1000).toISOString(),
        cardFee: 0,
      },
    ]);
    expect(amount).toBeGreaterThan(0);
  });

  it('is receipted once: the provider repeating its success, under a new event id, makes no second receipt', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const { paymentId } = await bookAndPay(app, provider, guest, await published(app, owner), 10);

    expect(await succeed(app, paymentId)).toBe(200);
    expect(await succeed(app, paymentId)).toBe(200);

    expect((await receiptsOf(app, guest.token)).map(receipt => receipt.number)).toEqual([1]);
  });

  it('makes no receipt when the provider says it failed, and the next success is numbered 1', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const failed = await bookAndPay(app, provider, guest, listingId, 10);
    const paid = await bookAndPay(app, provider, guest, listingId, 20);

    expect(await deliver(app, eventBody('payment.failed', { id: failed.paymentId, status: 'failed' }))).toBe(200);
    expect(await receiptsOf(app, guest.token)).toEqual([]);

    expect(await succeed(app, paid.paymentId)).toBe(200);
    expect(await receiptsOf(app, guest.token)).toEqual([expect.objectContaining({ number: 1, bookingId: paid.id })]);
  });

  it('lists the most recent receipt first, and shows a traveller only the receipts of their own bookings', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stranger = await account(app, 'other@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const first = await bookAndPay(app, provider, guest, listingId, 10);
    const second = await bookAndPay(app, provider, guest, listingId, 20);
    expect(await succeed(app, first.paymentId)).toBe(200);
    expect(await succeed(app, second.paymentId)).toBe(200);

    const listed = await receiptsOf(app, guest.token);
    expect(listed.map(receipt => [receipt.number, receipt.bookingId])).toEqual([
      [2, second.id],
      [1, first.id],
    ]);
    expect(await receiptsOf(app, stranger.token)).toEqual([]);
    expect(await receiptsOf(app, owner.token)).toEqual([]);
  });

  it('asks for the receipts only of a signed-in account', async () => {
    const app = await start(await providerAt());
    expect((await send(app, 'GET', '/receipts/mine')).status).toBe(401);
  });
});

describe('receipt numbers', () => {
  it('run 1, 2, 3, … with no gap and no repeat when many payments succeed at the same moment', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const paid: { paymentId: string }[] = [];
    for (let i = 0; i < 8; i++) {
      paid.push(await bookAndPay(app, provider, guest, listingId, 10 + i * 4));
    }

    const statuses = await Promise.all(paid.map(payment => succeed(app, payment.paymentId)));
    expect(statuses).toEqual(paid.map(() => 200));

    const numbers = (await receiptsOf(app, guest.token)).map(receipt => receipt.number).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('stay gapless across two servers sharing the database, whichever server hears each success', async () => {
    const provider = await providerAt();
    const first = await start(provider);
    const second = await start(provider, databaseUrl);
    const owner = await account(first, 'host@example.com', ['host']);
    const guest = await account(first, 'traveller@example.com', ['traveller']);
    const listingId = await published(first, owner);
    const paid: string[] = [];
    for (let i = 0; i < 6; i++) {
      paid.push((await bookAndPay(first, provider, guest, listingId, 10 + i * 4)).paymentId);
    }

    const statuses = await Promise.all(paid.map((paymentId, i) => succeed(i % 2 === 0 ? first : second, paymentId)));
    expect(statuses).toEqual(paid.map(() => 200));

    const numbers = (await receiptsOf(second, guest.token)).map(receipt => receipt.number).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('a refund that succeeds', () => {
  it('is receipted with a positive amount after the payment it refunds, once the provider says it succeeded', async () => {
    const provider = await providerAt();
    // A one-second deadline and background work every second: the payment succeeds after its booking lapsed, so it is refunded.
    const app = await start(provider, databaseUrl, { paymentTtlSeconds: 1, jobsIntervalSeconds: 1 });
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const { id, paymentId, amount } = await bookAndPay(app, provider, guest, await published(app, owner), 10);

    await pause(2500);
    expect(await succeed(app, paymentId)).toBe(200);
    await until(() => provider.refunds.size === 1);
    // The refund is asked, not yet reported: only the payment is receipted.
    expect((await receiptsOf(app, guest.token)).map(receipt => receipt.kind)).toEqual(['payment']);

    const refund = [...provider.refunds.values()][0];
    const reported = eventBody('refund.succeeded', { id: refund.id, payment: paymentId, status: 'succeeded' });
    expect(await deliver(app, reported)).toBe(200);

    expect(await receiptsOf(app, guest.token)).toEqual([
      { number: 2, kind: 'refund', bookingId: id, amount, currency: 'EUR', at: expect.any(String), cardFee: 0 },
      { number: 1, kind: 'payment', bookingId: id, amount, currency: 'EUR', at: expect.any(String), cardFee: 0 },
    ]);
    expect(amount).toBeGreaterThan(0);
  });
});
