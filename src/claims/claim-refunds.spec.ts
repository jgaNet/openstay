import { createHmac } from 'node:crypto';
import { createApplication, Application } from '../app';
import { FakeProvider, ReceivedRequest, startFakeProvider } from '../payments/fake-provider';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const ADMIN = 'admin@example.com';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const DAY_MS = 86_400_000;
/** Long enough that a booking left unpaid is not lapsed by the clock moved in these tests. */
const LONG_PAYMENT_TTL_SECONDS = 30 * 86_400;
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
const NOTE = 'The photos show the damage.';
const CLAIM = { amount: 5000, description: 'The shower did not work for the whole stay.' };

interface Account {
  id: string;
  email: string;
  token: string;
}

interface Claim {
  id: string;
  status: string;
  decision: { outcome: string; note: string; amount: number | null; at: string } | null;
  refund: { amount: number; status: string } | null;
}

interface BookingBody {
  id: string;
  total: number;
  payment: { status: string; amount: number; refunded: number } | null;
}

interface ListedRefund {
  id: string;
  amount: number;
  reason: string | null;
  by: string | null;
  status: string;
  at: string;
}

interface AuditEntry {
  id: string;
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

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const nowSeconds = () => Math.floor(Date.now() / 1000);

/** Waits until `check` holds, looking again every 25 milliseconds; fails after five seconds. */
async function eventually(check: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('the condition did not hold in time');
    await pause(25);
  }
}

/** Lets the background work run a few times, for a test that expects it to do nothing. */
const settle = () => pause(1500);

/** The date `days` after the machine's today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

interface Setup {
  offsetDays: number;
  provider?: FakeProvider;
  paymentTtlSeconds?: number;
}

/**
 * A server on the database, with OpenStay's clock moved `offsetDays` days from the machine's. With a `provider`, the server pays
 * and refunds through it; without one, a refund the provider would make is refused (409). Background work runs every second.
 */
async function startAt({ offsetDays, provider, paymentTtlSeconds = 3600 }: Setup): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    paymentProviderUrl: provider?.url,
    paymentProviderKey: provider === undefined ? undefined : KEY,
    paymentWebhookSecret: provider === undefined ? undefined : SECRET,
    paymentTtlSeconds,
    jobsIntervalSeconds: 1,
    clockOffsetDays: offsetDays,
    adminEmails: ADMIN,
  });
  await app.start(0);
  started.push(app);
  return app;
}

/** Stops the server and starts it again on the same database, with the clock at `offsetDays` and the given provider (if any). */
async function restart(app: Application, setup: Setup): Promise<Application> {
  started.splice(started.indexOf(app), 1);
  await app.stop();
  return startAt(setup);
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
  const { token } = (await signedIn.json()) as { token: string };
  return { id, email, token };
}

async function published(app: Application, host: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, host.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, host.token)).status).toBe(200);
  return id;
}

/** Books a three-night stay of the listing, checking in `days` from today, and answers the booking's id. */
async function bookingOf(app: Application, traveller: Account, listingId: string, days: number): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(days), checkOut: daysFromToday(days + 3), guests: 2 },
    traveller.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const booked = await send(app, 'POST', '/bookings', { quoteId }, traveller.token);
  expect(booked.status).toBe(201);
  return ((await booked.json()) as { id: string }).id;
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

const succeed = (app: Application, paymentId: string) =>
  deliver(app, 'payment.succeeded', { id: paymentId, status: 'succeeded', fee: 0 });

/** The refund requests the provider received, in order. */
const refundAsks = (provider: FakeProvider): ReceivedRequest[] =>
  provider.requests.filter(request => request.method === 'POST' && request.path === '/refunds');

/** The amounts the provider was asked to refund, in the order it was asked. */
const askedAmounts = (provider: FakeProvider): number[] =>
  refundAsks(provider).map(request => (request.body as { amount: number }).amount);

/**
 * A host and a traveller, and a stay of their listing paid through the provider, which said it succeeded. The stay checks in
 * `days` from today; the server is then moved to `offsetDays` (5 by default: the stay has taken place) with the provider.
 */
async function paidStay(provider: FakeProvider, { days = 1, offsetDays = 5 } = {}) {
  const first = await startAt({ offsetDays: 0, provider });
  const host = await account(first, 'host@example.com', ['host']);
  const traveller = await account(first, 'traveller@example.com', ['traveller']);
  const listingId = await published(first, host);
  const id = await bookingOf(first, traveller, listingId, days);
  const total = (await read(first, id, traveller)).total;
  expect((await send(first, 'POST', `/bookings/${id}/pay`, undefined, traveller.token)).status).toBe(201);
  const paymentId = [...provider.payments.values()].at(-1)!.id;
  expect(await succeed(first, paymentId)).toBe(200);
  const app = await restart(first, { offsetDays, provider });
  return { app, host, traveller, id, total, paymentId };
}

/** A stay of the host and traveller, booked and declared paid by the host (no provider payment behind it). */
async function declaredStay(provider: FakeProvider, offsetDays: number) {
  const first = await startAt({ offsetDays: 0, provider });
  const host = await account(first, 'host@example.com', ['host']);
  const traveller = await account(first, 'traveller@example.com', ['traveller']);
  const listingId = await published(first, host);
  const id = await bookingOf(first, traveller, listingId, 1);
  expect((await send(first, 'POST', `/bookings/${id}/declare-paid`, undefined, host.token)).status).toBe(200);
  const app = await restart(first, { offsetDays, provider });
  return { app, host, traveller, id };
}

async function openClaim(app: Application, bookingId: string, token: string, body = CLAIM): Promise<string> {
  const response = await send(app, 'POST', `/bookings/${bookingId}/claims`, body, token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function answer(app: Application, claimId: string, token: string): Promise<void> {
  expect((await send(app, 'POST', `/claims/${claimId}/answer`, { text: 'The host disagrees.' }, token)).status).toBe(
    200,
  );
}

async function claimOf(app: Application, claimId: string, token: string): Promise<Claim> {
  const response = await send(app, 'GET', `/claims/${claimId}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Claim;
}

async function decide(app: Application, claimId: string, token: string, outcome: string, amount?: number) {
  const body = amount === undefined ? { outcome, note: NOTE } : { outcome, note: NOTE, amount };
  return send(app, 'POST', `/admin/claims/${claimId}/decide`, body, token);
}

async function refundsOf(app: Application, bookingId: string, viewer: Account): Promise<ListedRefund[]> {
  const response = await send(app, 'GET', `/bookings/${bookingId}/refunds`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as ListedRefund[];
}

async function auditAbout(app: Application, subjectId: string, token: string): Promise<AuditEntry[]> {
  const response = await send(app, 'GET', `/admin/audit?subjectId=${encodeURIComponent(subjectId)}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as AuditEntry[];
}

describe('a claim decided with money (request 72)', () => {
  it('refunds the traveller the amount decided, asked of the provider once, and reads it refunded once the provider says so', async () => {
    const provider = await providerAt();
    const { app, host, traveller, id, paymentId } = await paidStay(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const claim = await openClaim(app, id, traveller.token);
    await answer(app, claim, host.token);

    expect((await decide(app, claim, admin.token, 'traveller')).status).toBe(200);
    const decided = await claimOf(app, claim, traveller.token);
    expect(decided.decision).toEqual({
      outcome: 'traveller',
      note: NOTE,
      amount: CLAIM.amount,
      at: expect.any(String),
    });
    // The background work may already have asked the provider by the time this is read: owed, or pending.
    expect(decided.refund?.amount).toBe(CLAIM.amount);
    expect(['owed', 'pending']).toContain(decided.refund?.status);

    await eventually(() => refundAsks(provider).length === 1);
    expect(refundAsks(provider)[0].body).toEqual(
      expect.objectContaining({ payment: paymentId, amount: CLAIM.amount, reference: id }),
    );
    await eventually(async () => (await claimOf(app, claim, traveller.token)).refund?.status === 'pending');

    expect(
      await deliver(app, 'refund.succeeded', {
        id: provider.refunds.get('re_1')!.id,
        payment: paymentId,
        amount: CLAIM.amount,
        status: 'succeeded',
      }),
    ).toBe(200);
    expect((await claimOf(app, claim, traveller.token)).refund).toEqual({ amount: CLAIM.amount, status: 'refunded' });
    expect(await refundsOf(app, id, traveller)).toEqual([
      {
        currency: 'EUR',
        id: expect.any(String),
        amount: CLAIM.amount,
        reason: NOTE,
        by: admin.id,
        status: 'refunded',
        at: expect.any(String),
      },
    ]);
    expect((await read(app, id, traveller)).payment?.refunded).toBe(CLAIM.amount);

    const entries = await auditAbout(app, claim, admin.token);
    expect(entries.map(entry => [entry.action, entry.note])).toEqual([['claim-decided', NOTE]]);
    expect(askedAmounts(provider)).toEqual([CLAIM.amount]);
  });

  it('takes the amount given, from 1 cent up to the claim’s amount, and refuses an amount for any other decision (400)', async () => {
    const provider = await providerAt();
    const { app, host, traveller, id, paymentId } = await paidStay(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const claim = await openClaim(app, id, traveller.token);
    await answer(app, claim, host.token);

    expect((await decide(app, claim, admin.token, 'traveller', CLAIM.amount + 1)).status).toBe(400);
    expect((await decide(app, claim, admin.token, 'traveller', 0)).status).toBe(400);
    expect((await decide(app, claim, admin.token, 'traveller', 12.5)).status).toBe(400);
    expect((await decide(app, claim, admin.token, 'host', 1200)).status).toBe(400);
    expect((await decide(app, claim, admin.token, 'rejected', 1200)).status).toBe(400);
    const untouched = await claimOf(app, claim, traveller.token);
    expect(untouched.status).toBe('answered');
    expect(untouched.decision).toBeNull();
    expect(untouched.refund).toBeNull();
    await settle();
    expect(refundAsks(provider)).toHaveLength(0);

    expect((await decide(app, claim, admin.token, 'traveller', 1200)).status).toBe(200);
    const decided = await claimOf(app, claim, traveller.token);
    expect(decided.decision?.amount).toBe(1200);
    expect(decided.refund?.amount).toBe(1200);
    expect(['owed', 'pending']).toContain(decided.refund?.status);
    await eventually(() => refundAsks(provider).length === 1);
    expect(refundAsks(provider)[0].body).toEqual(expect.objectContaining({ payment: paymentId, amount: 1200 }));
  });

  it('a claim the host opened, decided for the traveller, is owed nothing and moves nothing', async () => {
    const provider = await providerAt();
    const { app, host, traveller, id } = await paidStay(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const claim = await openClaim(app, id, host.token);
    await answer(app, claim, traveller.token);

    expect((await decide(app, claim, admin.token, 'traveller')).status).toBe(200);
    const decided = await claimOf(app, claim, host.token);
    expect(decided.decision?.amount).toBeNull();
    expect(decided.refund).toBeNull();
    await settle();
    expect(refundAsks(provider)).toHaveLength(0);
    expect(await refundsOf(app, id, traveller)).toEqual([]);
  });

  it('a rejected claim, or one decided for the host, moves nothing, whoever opened it', async () => {
    const provider = await providerAt();
    const { app, host, traveller, id } = await paidStay(provider);
    const admin = await account(app, ADMIN, ['traveller']);

    const rejected = await openClaim(app, id, traveller.token);
    await answer(app, rejected, host.token);
    expect((await decide(app, rejected, admin.token, 'rejected')).status).toBe(200);
    expect(await claimOf(app, rejected, traveller.token)).toMatchObject({ decision: { amount: null }, refund: null });

    const forHost = await openClaim(app, id, traveller.token);
    await answer(app, forHost, host.token);
    expect((await decide(app, forHost, admin.token, 'host')).status).toBe(200);
    expect(await claimOf(app, forHost, traveller.token)).toMatchObject({ decision: { amount: null }, refund: null });

    await settle();
    expect(refundAsks(provider)).toHaveLength(0);
  });

  it('a booking declared paid by its host is decided and moves nothing: nothing was paid through the provider', async () => {
    const provider = await providerAt();
    const { app, host, traveller, id } = await declaredStay(provider, 5);
    const admin = await account(app, ADMIN, ['traveller']);
    const claim = await openClaim(app, id, traveller.token);
    await answer(app, claim, host.token);

    expect((await decide(app, claim, admin.token, 'traveller')).status).toBe(200);
    const decided = await claimOf(app, claim, traveller.token);
    expect(decided.decision?.amount).toBe(CLAIM.amount);
    expect(decided.refund).toBeNull();
    await settle();
    expect(refundAsks(provider)).toHaveLength(0);
  });

  it('a stay never paid through the provider is decided and moves nothing', async () => {
    const provider = await providerAt();
    const first = await startAt({ offsetDays: 0, provider, paymentTtlSeconds: LONG_PAYMENT_TTL_SECONDS });
    const host = await account(first, 'host@example.com', ['host']);
    const traveller = await account(first, 'traveller@example.com', ['traveller']);
    const listingId = await published(first, host);
    const id = await bookingOf(first, traveller, listingId, 1);
    const app = await restart(first, { offsetDays: 12, provider, paymentTtlSeconds: LONG_PAYMENT_TTL_SECONDS });
    const admin = await account(app, ADMIN, ['traveller']);
    const claim = await openClaim(app, id, traveller.token);
    await answer(app, claim, host.token);

    expect((await decide(app, claim, admin.token, 'traveller')).status).toBe(200);
    expect(await claimOf(app, claim, traveller.token)).toMatchObject({
      decision: { amount: CLAIM.amount },
      refund: null,
    });
    await settle();
    expect(refundAsks(provider)).toHaveLength(0);
  });

  it('the refund is what is left of what was paid after the host’s refunds, and a host refund after it cannot take more', async () => {
    const provider = await providerAt();
    const { app, host, traveller, id, total } = await paidStay(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const hostRefund = await send(
      app,
      'POST',
      `/bookings/${id}/refunds`,
      { amount: total - 2000, reason: 'a broken shower' },
      host.token,
    );
    expect(hostRefund.status).toBe(201);
    const claim = await openClaim(app, id, traveller.token);
    await answer(app, claim, host.token);

    expect((await decide(app, claim, admin.token, 'traveller')).status).toBe(200);
    const decided = await claimOf(app, claim, traveller.token);
    expect(decided.decision?.amount).toBe(CLAIM.amount);
    expect(decided.refund?.amount).toBe(2000);
    await eventually(() => askedAmounts(provider).length === 2);
    expect(askedAmounts(provider).sort((a, b) => a - b)).toEqual([2000, total - 2000]);

    const over = await send(app, 'POST', `/bookings/${id}/refunds`, { amount: 1, reason: 'one more' }, host.token);
    expect(over.status).toBe(409);
  });

  it('when nothing is left to refund, nothing is sent and the refund is null; the decision keeps what was owed', async () => {
    const provider = await providerAt();
    const { app, host, traveller, id, total } = await paidStay(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    expect(
      (await send(app, 'POST', `/bookings/${id}/refunds`, { amount: total, reason: 'the whole stay' }, host.token))
        .status,
    ).toBe(201);
    const claim = await openClaim(app, id, traveller.token);
    await answer(app, claim, host.token);

    expect((await decide(app, claim, admin.token, 'traveller')).status).toBe(200);
    const decided = await claimOf(app, claim, traveller.token);
    expect(decided.decision?.amount).toBe(CLAIM.amount);
    expect(decided.refund).toBeNull();
    await eventually(() => askedAmounts(provider).length === 1);
    await settle();
    expect(askedAmounts(provider)).toEqual([total]);
  });

  it('decided once: a second decision is refused (409) and asks the provider for nothing more', async () => {
    const provider = await providerAt();
    const { app, host, traveller, id } = await paidStay(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const claim = await openClaim(app, id, traveller.token);
    await answer(app, claim, host.token);

    expect((await decide(app, claim, admin.token, 'traveller')).status).toBe(200);
    expect((await decide(app, claim, admin.token, 'traveller', 1000)).status).toBe(409);
    await eventually(() => refundAsks(provider).length === 1);
    await settle();
    expect(askedAmounts(provider)).toEqual([CLAIM.amount]);
    expect((await claimOf(app, claim, traveller.token)).decision?.amount).toBe(CLAIM.amount);
  });

  it('a refund the provider refuses is asked again until it accepts it, and a server killed and started again asks once more at most', async () => {
    const provider = await providerAt();
    const { app: first, host, traveller, id, paymentId } = await paidStay(provider);
    const admin = await account(first, ADMIN, ['traveller']);
    const claim = await openClaim(first, id, traveller.token);
    await answer(first, claim, host.token);

    provider.mode = 'down';
    expect((await decide(first, claim, admin.token, 'traveller')).status).toBe(200);
    await eventually(() => refundAsks(provider).length >= 1);
    expect(provider.refunds.size).toBe(0);
    expect((await claimOf(first, claim, traveller.token)).refund).toEqual({ amount: CLAIM.amount, status: 'owed' });

    provider.mode = 'ok';
    const app = await restart(first, { offsetDays: 5, provider });
    await eventually(() => provider.refunds.size === 1);
    expect(new Set(refundAsks(provider).map(request => request.headers['idempotency-key'])).size).toBe(1);
    expect(provider.refunds.get('re_1')).toEqual(
      expect.objectContaining({ payment: paymentId, amount: CLAIM.amount, reference: id }),
    );
    await eventually(async () => (await claimOf(app, claim, traveller.token)).refund?.status === 'pending');
    expect(
      await deliver(app, 'refund.succeeded', {
        id: 're_1',
        payment: paymentId,
        amount: CLAIM.amount,
        status: 'succeeded',
      }),
    ).toBe(200);
    expect((await claimOf(app, claim, traveller.token)).refund?.status).toBe('refunded');
  });

  it('a refund reported failed is asked again as a new refund, and a success reported twice counts once', async () => {
    const provider = await providerAt();
    const { app, host, traveller, id, paymentId } = await paidStay(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const claim = await openClaim(app, id, traveller.token);
    await answer(app, claim, host.token);

    expect((await decide(app, claim, admin.token, 'traveller')).status).toBe(200);
    await eventually(() => provider.refunds.size === 1);
    const failed = provider.refunds.get('re_1')!;
    failed.status = 'failed';
    expect(await deliver(app, 'refund.failed', { id: failed.id, payment: paymentId, status: 'failed' })).toBe(200);

    await eventually(() => provider.refunds.size === 2);
    expect(provider.refunds.get('re_2')).toEqual(expect.objectContaining({ amount: CLAIM.amount, status: 'pending' }));
    const success = { id: 're_2', payment: paymentId, amount: CLAIM.amount, status: 'succeeded' };
    expect(await deliver(app, 'refund.succeeded', success)).toBe(200);
    expect(await deliver(app, 'refund.succeeded', success)).toBe(200);

    expect((await claimOf(app, claim, traveller.token)).refund).toEqual({ amount: CLAIM.amount, status: 'refunded' });
    expect((await read(app, id, traveller)).payment?.refunded).toBe(CLAIM.amount);
    expect(provider.refunds.size).toBe(2);
  });

  it('a server with no payment provider refuses the decision (409) and writes nothing', async () => {
    const provider = await providerAt();
    const { app: first, host, traveller, id } = await paidStay(provider);
    const admin = await account(first, ADMIN, ['traveller']);
    const claim = await openClaim(first, id, traveller.token);
    await answer(first, claim, host.token);

    const app = await restart(first, { offsetDays: 5 });
    expect((await decide(app, claim, admin.token, 'traveller')).status).toBe(409);
    const untouched = await claimOf(app, claim, traveller.token);
    expect(untouched.status).toBe('answered');
    expect(untouched.decision).toBeNull();
    expect(untouched.refund).toBeNull();
    expect(await auditAbout(app, claim, admin.token)).toEqual([]);
    expect(refundAsks(provider)).toHaveLength(0);
  });
});
