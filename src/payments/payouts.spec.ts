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

/** Background work every second, so a payout is made within a second of being due. */
async function start(
  provider: FakeProvider | undefined,
  options: { paymentTtlSeconds?: number; jobsIntervalSeconds?: number } = {},
): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    ...(provider === undefined ? {} : { paymentProviderUrl: provider.url, paymentProviderKey: KEY }),
    paymentWebhookSecret: SECRET,
    jobsIntervalSeconds: 1,
    ...options,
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

/** A published listing of the host, with a tourist tax per guest and night when one is given. */
async function published(app: Application, owner: Account, touristTax = 0): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  if (touristTax > 0) {
    const taxed = await send(app, 'PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: touristTax }, owner.token);
    expect(taxed.status).toBe(200);
  }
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

/** A stay of the host's listing, booked by the traveller and paid. The provider's payment id is the last one it made. */
async function paidStay(
  app: Application,
  provider: FakeProvider,
  owner: Account,
  guest: Account,
  { checkIn = 0, touristTax = 0 }: { checkIn?: number; touristTax?: number } = {},
): Promise<{ id: string; total: number; paymentId: string }> {
  const id = await bookingOf(app, guest, await published(app, owner, touristTax), checkIn);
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

/** The refund requests the provider received, in order. */
const refundAsks = (provider: FakeProvider): ReceivedRequest[] =>
  provider.requests.filter(request => request.method === 'POST' && request.path === '/refunds');

/** The idempotency key a request was sent with, as text. */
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

describe('the payout of a paid booking', () => {
  it('is made once the check-in has begun: to the enabled account, with the booking as reference, what was paid less the fee', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const accountId = await openAccount(app, owner);
    await enable(app, provider, accountId);
    // A tourist tax of 500 per guest and night: it is part of the total, and goes to the host with the rest.
    const stay = await paidStay(app, provider, owner, guest, { touristTax: 500 });

    expect(await succeed(app, stay.paymentId, 300)).toBe(200);

    await until(() => payoutAsks(provider).length === 1);
    expect(payoutAsks(provider)[0].body).toEqual({
      account: accountId,
      amount: stay.total - 300,
      reference: stay.id,
      currency: 'EUR',
    });
    expect(await listed(app, owner)).toEqual([
      {
        id: expect.any(String),
        bookingIds: [stay.id],
        amount: stay.total - 300,
        currency: 'EUR',
        status: 'pending',
        at: expect.any(String),
      },
    ]);
  });

  it('is not made before the check-in date', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enable(app, provider, await openAccount(app, owner));
    const stay = await paidStay(app, provider, owner, guest, { checkIn: 1 });

    expect(await succeed(app, stay.paymentId)).toBe(200);
    await pause(2500);

    expect(payoutAsks(provider)).toHaveLength(0);
    expect(await listed(app, owner)).toEqual([]);
  });

  it('waits for the host to have an enabled account, and is made once it has one', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const accountId = await openAccount(app, owner);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);

    await pause(2500);
    expect(payoutAsks(provider)).toHaveLength(0);

    await enable(app, provider, accountId);
    await until(() => payoutAsks(provider).length === 1);
    expect(payoutAsks(provider)[0].body).toEqual({
      account: accountId,
      amount: stay.total,
      reference: stay.id,
      currency: 'EUR',
    });
  });

  it('is made once per booking: however many runs follow, the provider is asked once', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enable(app, provider, await openAccount(app, owner));
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length === 1);

    await pause(2500);

    expect(payoutAsks(provider)).toHaveLength(1);
    expect(provider.payouts.size).toBe(1);
  });

  it('a payout the provider refused is asked again with the same key, and the provider makes it once', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enable(app, provider, await openAccount(app, owner));
    const stay = await paidStay(app, provider, owner, guest);

    provider.mode = 'down';
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length >= 2);
    expect(provider.payouts.size).toBe(0);

    provider.mode = 'ok';
    await until(() => provider.payouts.size === 1);
    expect(new Set(payoutAsks(provider).map(keyOf)).size).toBe(1);
    const asked = payoutAsks(provider).length;
    await pause(2500);
    expect(payoutAsks(provider)).toHaveLength(asked);
  });

  it('asked and opened at the provider, then lost before OpenStay kept it, is asked again after a restart and made once', async () => {
    const provider = await providerAt();
    // Background work runs at start and on each webhook, not on a timer, so the run that is cut short is the only one.
    const app = await start(provider, { jobsIntervalSeconds: 3600 });
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enable(app, provider, await openAccount(app, owner));
    const stay = await paidStay(app, provider, owner, guest);

    // The provider makes the payout, then fails to answer: OpenStay has not kept its id when the server stops.
    provider.mode = 'opened-then-down';
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await until(() => provider.payouts.size === 1);
    await app.stop();
    started.splice(started.indexOf(app), 1);
    provider.mode = 'ok';

    const restarted = await start(provider);
    await until(() => payoutAsks(provider).length >= 2);
    await pause(2500);

    expect(payoutAsks(provider)).toHaveLength(2);
    expect(new Set(payoutAsks(provider).map(keyOf)).size).toBe(1);
    expect(provider.payouts.size).toBe(1);
    expect(await listed(restarted, owner)).toHaveLength(1);
  });

  it('is held while a refund of its payment is under way, then paid less what was refunded', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const accountId = await openAccount(app, owner);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId, 300)).toBe(200);
    // The host refunds 1000 while the account is not yet enabled, so nothing is paid out before the refund settles.
    const refunded = await send(
      app,
      'POST',
      `/bookings/${stay.id}/refunds`,
      { amount: 1000, reason: 'Late arrival' },
      owner.token,
    );
    expect(refunded.status).toBe(201);
    await until(() => refundAsks(provider).length === 1);

    await enable(app, provider, accountId);
    await pause(2500);
    expect(payoutAsks(provider)).toHaveLength(0);

    expect(
      await deliver(app, 'refund.succeeded', {
        id: [...provider.refunds.values()][0].id,
        payment: [...provider.payments.values()][0].id,
      }),
    ).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
    expect(payoutAsks(provider)[0].body).toEqual({
      currency: 'EUR',
      account: accountId,
      amount: stay.total - 300 - 1000,
      reference: stay.id,
    });
  });

  it('a booking cancelled after it was paid is paid what was not refunded of it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const accountId = await openAccount(app, owner);
    const stay = await paidStay(app, provider, owner, guest, { touristTax: 500 });
    expect(await succeed(app, stay.paymentId, 300)).toBe(200);

    // On the check-in day a moderate stay gives back its tourist tax only: 2 guests, 3 nights, 500 each.
    const cancelled = await send(app, 'POST', `/bookings/${stay.id}/cancel`, undefined, guest.token);
    expect(cancelled.status).toBe(200);
    await until(() => refundAsks(provider).length === 1);
    expect(refundAsks(provider)[0].body).toEqual({
      payment: stay.paymentId,
      amount: 3000,
      reference: stay.id,
      currency: 'EUR',
    });
    expect(
      await deliver(app, 'refund.succeeded', { id: [...provider.refunds.values()][0].id, payment: stay.paymentId }),
    ).toBe(200);

    await enable(app, provider, accountId);
    await until(() => payoutAsks(provider).length === 1);
    expect(payoutAsks(provider)[0].body).toEqual({
      account: accountId,
      amount: stay.total - 300 - 3000,
      reference: stay.id,
      currency: 'EUR',
    });
  });

  it('a booking cancelled by the host and refunded in full is paid nothing', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const accountId = await openAccount(app, owner);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);

    expect((await send(app, 'POST', `/bookings/${stay.id}/cancel`, undefined, owner.token)).status).toBe(200);
    await until(() => refundAsks(provider).length === 1);
    expect(refundAsks(provider)[0].body).toEqual({
      payment: stay.paymentId,
      amount: stay.total,
      reference: stay.id,
      currency: 'EUR',
    });
    expect(
      await deliver(app, 'refund.succeeded', { id: [...provider.refunds.values()][0].id, payment: stay.paymentId }),
    ).toBe(200);

    await enable(app, provider, accountId);
    await pause(2500);
    expect(payoutAsks(provider)).toHaveLength(0);
    expect(await listed(app, owner)).toEqual([]);
  });

  it('a lapsed booking is paid nothing: its payment that succeeds late is refunded in full', async () => {
    const provider = await providerAt();
    const app = await start(provider, { paymentTtlSeconds: 1 });
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enable(app, provider, await openAccount(app, owner));
    const stay = await paidStay(app, provider, owner, guest);

    // The deadline passes while the payment is still under way; then the provider says it succeeded.
    await pause(2500);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await until(() => refundAsks(provider).length === 1);
    expect(refundAsks(provider)[0].body).toEqual({
      payment: stay.paymentId,
      amount: stay.total,
      reference: stay.id,
      currency: 'EUR',
    });
    expect(
      await deliver(app, 'refund.succeeded', { id: [...provider.refunds.values()][0].id, payment: stay.paymentId }),
    ).toBe(200);

    await pause(2500);
    expect(payoutAsks(provider)).toHaveLength(0);
    expect(await listed(app, owner)).toEqual([]);
  });

  it('is nothing when the fee takes all of what was paid', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enable(app, provider, await openAccount(app, owner));
    const stay = await paidStay(app, provider, owner, guest);

    expect(await succeed(app, stay.paymentId, stay.total)).toBe(200);
    await pause(2500);

    expect(payoutAsks(provider)).toHaveLength(0);
    expect(await listed(app, owner)).toEqual([]);
  });

  it('reads paid once the provider says so, and is not made again', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enable(app, provider, await openAccount(app, owner));
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId, 300)).toBe(200);
    await until(() => payoutAsks(provider).length === 1);

    const payout = [...provider.payouts.values()][0];
    expect(await deliver(app, 'payout.paid', { ...payout, status: 'paid' })).toBe(200);

    expect((await listed(app, owner))[0].status).toBe('paid');
    await pause(2500);
    expect(payoutAsks(provider)).toHaveLength(1);
  });

  it('a payout the provider reports failed reads failed, and the booking is paid again as a new payout listed beside it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enable(app, provider, await openAccount(app, owner));
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId, 300)).toBe(200);
    await until(() => payoutAsks(provider).length === 1);

    const failed = [...provider.payouts.values()][0];
    expect(await deliver(app, 'payout.failed', { ...failed, status: 'failed' })).toBe(200);

    await until(() => payoutAsks(provider).length === 2);
    expect(provider.payouts.size).toBe(2);
    expect(payoutAsks(provider)[1].body).toEqual(payoutAsks(provider)[0].body);
    expect(keyOf(payoutAsks(provider)[1])).not.toBe(keyOf(payoutAsks(provider)[0]));
    await untilListed(app, owner, payouts => payouts.length === 2 && payouts[0].status === 'pending');
    const payouts = await listed(app, owner);
    expect(payouts).toEqual([
      {
        currency: 'EUR',
        id: expect.any(String),
        bookingIds: [stay.id],
        amount: stay.total - 300,
        status: 'pending',
        at: expect.any(String),
      },
      {
        currency: 'EUR',
        id: expect.any(String),
        bookingIds: [stay.id],
        amount: stay.total - 300,
        status: 'failed',
        at: expect.any(String),
      },
    ]);
  });

  it('a failed payout and the one that replaces it never both read paid: a late paid report for the failed one changes nothing', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enable(app, provider, await openAccount(app, owner));
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
    const failed = [...provider.payouts.values()][0];
    expect(await deliver(app, 'payout.failed', { ...failed, status: 'failed' })).toBe(200);
    await until(() => payoutAsks(provider).length === 2);
    const replacement = [...provider.payouts.values()][1];

    // The provider's paid report for the payout that failed, arriving after the replacement was made, is not the later word.
    expect(await deliver(app, 'payout.paid', { ...failed, status: 'paid' })).toBe(200);
    expect((await listed(app, owner)).map(payout => payout.status)).not.toContain('paid');

    expect(await deliver(app, 'payout.paid', { ...replacement, status: 'paid' })).toBe(200);
    const payouts = await listed(app, owner);
    expect(payouts.map(payout => payout.status).sort()).toEqual(['failed', 'paid']);
    expect(payouts.filter(payout => payout.status === 'paid')).toHaveLength(1);
    await pause(2500);
    expect(payoutAsks(provider)).toHaveLength(2);
  });

  it('is held while the account of the host is disabled, and is paid once the provider enables the account again', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const accountId = await openAccount(app, owner);
    await enable(app, provider, accountId);
    provider.setStatus(accountId, 'disabled');
    expect(await deliver(app, 'account.updated', { id: accountId, status: 'disabled' })).toBe(200);
    const stay = await paidStay(app, provider, owner, guest);

    expect(await succeed(app, stay.paymentId, 300)).toBe(200);
    await pause(2500);
    expect(payoutAsks(provider)).toHaveLength(0);
    expect(await listed(app, owner)).toEqual([]);

    await enable(app, provider, accountId);
    await until(() => payoutAsks(provider).length === 1);
    expect(payoutAsks(provider)[0].body).toEqual({
      account: accountId,
      amount: stay.total - 300,
      reference: stay.id,
      currency: 'EUR',
    });
  });

  it('a payout that fails while the account is disabled is replaced once the provider enables the account again', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const accountId = await openAccount(app, owner);
    await enable(app, provider, accountId);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length === 1);

    provider.setStatus(accountId, 'disabled');
    expect(await deliver(app, 'account.updated', { id: accountId, status: 'disabled' })).toBe(200);
    const failed = [...provider.payouts.values()][0];
    expect(await deliver(app, 'payout.failed', { ...failed, status: 'failed' })).toBe(200);
    await pause(2500);
    expect(payoutAsks(provider)).toHaveLength(1);
    expect((await listed(app, owner)).map(payout => payout.status)).toEqual(['failed']);

    await enable(app, provider, accountId);
    await until(() => payoutAsks(provider).length === 2);
    await untilListed(app, owner, payouts => payouts.some(payout => payout.status === 'pending'));
    expect(provider.payouts.size).toBe(2);
    expect((await listed(app, owner)).map(payout => payout.status).sort()).toEqual(['failed', 'pending']);
  });

  it('a host lists its own payouts, the most recent first; a traveller and a stranger list none', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enable(app, provider, await openAccount(app, owner));
    await enable(app, provider, await openAccount(app, other));

    const first = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, first.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length === 1);
    const second = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, second.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length === 2);
    const elsewhere = await paidStay(app, provider, other, guest);
    expect(await succeed(app, elsewhere.paymentId)).toBe(200);
    await until(() => payoutAsks(provider).length === 3);

    expect((await listed(app, owner)).map(payout => payout.bookingIds)).toEqual([[second.id], [first.id]]);
    expect((await listed(app, other)).map(payout => payout.bookingIds)).toEqual([[elsewhere.id]]);
    expect((await send(app, 'GET', '/hosts/me/payouts', undefined, guest.token)).status).toBe(403);
    expect((await send(app, 'GET', '/hosts/me/payouts')).status).toBe(401);
  });

  it('a payout event that does not name the payout and its reference is refused, and changes nothing', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    await enable(app, provider, await openAccount(app, owner));
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId, 300)).toBe(200);
    await until(() => payoutAsks(provider).length === 1);

    expect(await deliver(app, 'payout.paid', { id: [...provider.payouts.values()][0].id })).toBe(400);
    expect(await deliver(app, 'payout.failed', { reference: stay.id })).toBe(400);
    expect((await listed(app, owner))[0].status).toBe('pending');
  });

  it('lists nothing and pays nothing on a server without a payment provider', async () => {
    const app = await start(undefined);
    const owner = await account(app, 'host@example.com', ['host']);

    await pause(2500);

    expect(await listed(app, owner)).toEqual([]);
  });
});
