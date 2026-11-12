import { createHmac } from 'node:crypto';
import { Application, createApplication } from '../app';
import { testDatabase } from '../testing/database';
import { FakeProvider, startFakeProvider } from '../payments/fake-provider';

const PASSWORD = 'correct horse';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const ADMIN = 'admin@example.com';
const DAY_MS = 86_400_000;
const PAYMENT_ENV = ['PAYMENT_PROVIDER_URL', 'PAYMENT_PROVIDER_KEY', 'PAYMENT_WEBHOOK_SECRET', 'ADMIN_EMAILS'] as const;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n', 'ascii'), Buffer.from([0, 1, 2, 3, 255])]);

interface Account {
  id: string;
  token: string;
}

interface Costs {
  month: string;
  provider: {
    payments: number;
    amount: number;
    fees: number;
    boreByHost: number;
    boreByOpenStay: number;
    boreByTraveller: number;
  };
  direct: { payments: number; amount: number; fees: number };
}

const ZEROS = {
  provider: { payments: 0, amount: 0, fees: 0, boreByHost: 0, boreByOpenStay: 0, boreByTraveller: 0 },
  direct: { payments: 0, amount: 0, fees: 0 },
};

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

async function providerAt(): Promise<FakeProvider> {
  const provider = await startFakeProvider(KEY);
  providers.push(provider);
  return provider;
}

/**
 * A started server on the database, with administrator `ADMIN`, payments set up on `provider`, and OpenStay's clock moved
 * `clockOffsetDays` days from the machine's. A booking request waits up to 90 days, so a clock moved forward does not expire it.
 */
async function start(provider: FakeProvider, clockOffsetDays = 0): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    jobsIntervalSeconds: 60,
    adminEmails: ADMIN,
    bookingRequestTtlSeconds: 90 * 86_400,
    clockOffsetDays,
    paymentProviderUrl: provider.url,
    paymentProviderKey: KEY,
    paymentWebhookSecret: SECRET,
  });
  await app.start(0);
  started.push(app);
  return app;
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

/** Waits until `check` holds, looking again every 25 milliseconds; fails after five seconds. */
async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('the condition did not hold in time');
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}

/** The date `days` after the machine's today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

/** The month `days` after the machine's today, as `YYYY-MM` in UTC. */
const monthAfter = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 7);
const thisMonth = () => monthAfter(0);

const nowSeconds = () => Math.floor(Date.now() / 1000);

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const traveller = (app: Application, email = 'guest@example.com') => account(app, email, ['traveller']);
const administrator = (app: Application) => account(app, ADMIN, ['host']);

async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** A booking of `booker` at `listingId`, for the three nights from `fromDays` days after today. Answers its id. */
async function bookingFrom(app: Application, booker: Account, listingId: string, fromDays: number): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(fromDays), checkOut: daysFromToday(fromDays + 3), guests: 2 },
    booker.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, booker.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** What a booking costs, in cents, as its traveller reads it. */
async function totalOf(app: Application, bookingId: string, token: string): Promise<number> {
  const response = await send(app, 'GET', `/bookings/${bookingId}`, undefined, token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { total: number }).total;
}

/** A webhook as the provider sends it, signed now. */
async function deliver(app: Application, event: { id: string; type: string; data: object }): Promise<number> {
  const created = nowSeconds();
  const body = JSON.stringify({ id: event.id, type: event.type, created, data: event.data });
  const signature = createHmac('sha256', SECRET).update(`${created}.${body}`).digest('hex');
  const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${created},v1=${signature}` },
    body,
  });
  return response.status;
}

const succeed = (app: Application, paymentId: string, fee: number, eventId = `evt_${paymentId}_ok`) =>
  deliver(app, { id: eventId, type: 'payment.succeeded', data: { id: paymentId, status: 'succeeded', fee } });

const fail = (app: Application, paymentId: string) =>
  deliver(app, { id: `evt_${paymentId}_failed`, type: 'payment.failed', data: { id: paymentId, reason: 'declined' } });

/** The provider's id of the payment OpenStay asked for `reference` (a booking's id, or `donation:<id>`). */
function providerPaymentOf(provider: FakeProvider, reference: string): string {
  const payment = [...provider.payments.values()].find(p => p.reference === reference);
  expect(payment).toBeDefined();
  return payment!.id;
}

/** Pays a booking as its traveller and answers the provider's id of the payment. */
async function payBooking(
  app: Application,
  provider: FakeProvider,
  guest: Account,
  bookingId: string,
): Promise<string> {
  const response = await send(app, 'POST', `/bookings/${bookingId}/pay`, undefined, guest.token);
  expect(response.status).toBe(201);
  return providerPaymentOf(provider, bookingId);
}

/** Gives a donation as `giver` and answers its id. */
async function give(app: Application, giver: Account, amount: number): Promise<string> {
  const response = await send(app, 'POST', '/donations', { amount }, giver.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** A month's costs, read by an administrator. */
async function costs(app: Application, month: string): Promise<Costs> {
  const response = await send(app, 'GET', `/admin/payment-costs?month=${month}`, undefined, await adminToken(app));
  expect(response.status).toBe(200);
  return (await response.json()) as Costs;
}

/** The token of the administrator, signed in (the account is made once per server). */
async function adminToken(app: Application): Promise<string> {
  const response = await send(app, 'POST', '/accounts/login', { email: ADMIN, password: PASSWORD });
  return ((await response.json()) as { token: string }).token;
}

describe('the payment costs of a month', () => {
  it('reads zeros in every field for a month nothing happened in, to an administrator', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    await administrator(app);
    const token = await adminToken(app);

    const response = await send(app, 'GET', '/admin/payment-costs?month=2001-01', undefined, token);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ month: '2001-01', ...ZEROS, currency: 'EUR' });
  });

  it('answers 401 to anyone signed out and 403 to anyone else, before the month is read', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const guest = await traveller(app);
    const owner = await host(app);

    expect((await send(app, 'GET', '/admin/payment-costs?month=2026-01')).status).toBe(401);
    expect((await send(app, 'GET', '/admin/payment-costs')).status).toBe(401);
    expect((await send(app, 'GET', '/admin/payment-costs?month=2026-01', undefined, guest.token)).status).toBe(403);
    expect((await send(app, 'GET', '/admin/payment-costs', undefined, owner.token)).status).toBe(403);
  });

  it('refuses a month that is not YYYY-MM with 400, and a request without one, to an administrator', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    await administrator(app);
    const token = await adminToken(app);

    expect((await send(app, 'GET', '/admin/payment-costs', undefined, token)).status).toBe(400);
    expect((await send(app, 'GET', '/admin/payment-costs?month=2026-13', undefined, token)).status).toBe(400);
    expect((await send(app, 'GET', '/admin/payment-costs?month=2026-00', undefined, token)).status).toBe(400);
    expect((await send(app, 'GET', '/admin/payment-costs?month=2026-1', undefined, token)).status).toBe(400);
    expect((await send(app, 'GET', '/admin/payment-costs?month=june', undefined, token)).status).toBe(400);
  });

  it('counts a booking payment that succeeded in the month, with its fee borne by its host', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    await administrator(app);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const first = await bookingFrom(app, guest, listingId, 10);
    const second = await bookingFrom(app, guest, listingId, 20);
    const firstTotal = await totalOf(app, first, guest.token);
    const secondTotal = await totalOf(app, second, guest.token);
    expect(await succeed(app, await payBooking(app, provider, guest, first), 300)).toBe(200);
    expect(await succeed(app, await payBooking(app, provider, guest, second), 500)).toBe(200);

    expect(await costs(app, thisMonth())).toEqual({
      currency: 'EUR',
      month: thisMonth(),
      provider: {
        payments: 2,
        amount: firstTotal + secondTotal,
        fees: 800,
        boreByHost: 800,
        boreByOpenStay: 0,
        boreByTraveller: 0,
      },
      direct: { payments: 0, amount: 0, fees: 0 },
    });
  });

  it('dates a payment by the month OpenStay learned it succeeded, on its own clock', async () => {
    const provider = await providerAt();
    // Forty days on, the booking is paid and the provider's success is learned: the webhook itself is dated now.
    const app = await start(provider, 40);
    await administrator(app);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookingFrom(app, guest, listingId, 50);
    const total = await totalOf(app, bookingId, guest.token);
    expect(await succeed(app, await payBooking(app, provider, guest, bookingId), 1234)).toBe(200);

    expect((await costs(app, monthAfter(40))).provider).toEqual({
      payments: 1,
      amount: total,
      fees: 1234,
      boreByHost: 1234,
      boreByOpenStay: 0,
      boreByTraveller: 0,
    });
    expect((await costs(app, thisMonth())).provider).toEqual(ZEROS.provider);
  });

  it('counts a donation paid in the month: its amount, and its fee borne by OpenStay', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    await administrator(app);
    const giver = await traveller(app);
    const id = await give(app, giver, 1500);
    expect(await succeed(app, providerPaymentOf(provider, `donation:${id}`), 45)).toBe(200);

    expect((await costs(app, thisMonth())).provider).toEqual({
      payments: 1,
      amount: 1500,
      fees: 45,
      boreByHost: 0,
      boreByOpenStay: 45,
      boreByTraveller: 0,
    });
  });

  it('keeps a booking fee on its host when the booking is cancelled and its payment refunded afterwards', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    await administrator(app);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookingFrom(app, guest, listingId, 10);
    const total = await totalOf(app, bookingId, guest.token);
    const paymentId = await payBooking(app, provider, guest, bookingId);
    expect(await succeed(app, paymentId, 300)).toBe(200);
    expect((await send(app, 'POST', `/bookings/${bookingId}/cancel`, undefined, guest.token)).status).toBe(200);
    await until(() => provider.refunds.size === 1);
    const refund = [...provider.refunds.values()][0];
    expect(
      await deliver(app, {
        id: `evt_${refund.id}_ok`,
        type: 'refund.succeeded',
        data: { id: refund.id, payment: paymentId, amount: refund.amount, status: 'succeeded' },
      }),
    ).toBe(200);

    expect((await costs(app, thisMonth())).provider).toEqual({
      payments: 1,
      amount: total,
      fees: 300,
      boreByHost: 300,
      boreByOpenStay: 0,
      boreByTraveller: 0,
    });
  });

  it('counts nothing for a payment that failed, one still under way, or a donation not yet paid', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    await administrator(app);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const failedBooking = await bookingFrom(app, guest, listingId, 10);
    const pendingBooking = await bookingFrom(app, guest, listingId, 20);
    const paidBooking = await bookingFrom(app, guest, listingId, 30);
    const failed = await payBooking(app, provider, guest, failedBooking);
    await payBooking(app, provider, guest, pendingBooking);
    const paid = await payBooking(app, provider, guest, paidBooking);
    await give(app, guest, 2000);
    expect(await fail(app, failed)).toBe(200);
    expect(await succeed(app, paid, 100)).toBe(200);

    expect((await costs(app, thisMonth())).provider).toEqual({
      payments: 1,
      amount: await totalOf(app, paidBooking, guest.token),
      fees: 100,
      boreByHost: 100,
      boreByOpenStay: 0,
      boreByTraveller: 0,
    });
  });

  it('counts a booking its host declared paid in the month, with its total and no fee', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    await administrator(app);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookingFrom(app, guest, listingId, 10);
    const total = await totalOf(app, bookingId, guest.token);

    expect((await send(app, 'POST', `/bookings/${bookingId}/declare-paid`, undefined, owner.token)).status).toBe(200);

    expect(await costs(app, thisMonth())).toEqual({
      currency: 'EUR',
      month: thisMonth(),
      provider: ZEROS.provider,
      direct: { payments: 1, amount: total, fees: 0 },
    });
  });

  it('counts a transfer its host confirmed in the month of the confirmation, as paid directly', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    await administrator(app);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookingFrom(app, guest, listingId, 10);
    const total = await totalOf(app, bookingId, guest.token);
    const sent = await fetch(`${app.address}/${app.apiPrefix}/bookings/${bookingId}/transfer-proof?name=receipt.pdf`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${guest.token}` },
      body: new Uint8Array(PDF),
    });
    expect(sent.status).toBe(201);
    expect((await send(app, 'POST', `/bookings/${bookingId}/transfer/confirm`, undefined, owner.token)).status).toBe(
      200,
    );

    expect((await costs(app, thisMonth())).direct).toEqual({ payments: 1, amount: total, fees: 0 });
  });

  it('dates a direct payment by the month OpenStay kept the declaration, on its own clock', async () => {
    const provider = await providerAt();
    const app = await start(provider, 40);
    await administrator(app);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookingFrom(app, guest, listingId, 50);
    const total = await totalOf(app, bookingId, guest.token);
    expect((await send(app, 'POST', `/bookings/${bookingId}/declare-paid`, undefined, owner.token)).status).toBe(200);

    expect((await costs(app, monthAfter(40))).direct).toEqual({ payments: 1, amount: total, fees: 0 });
    expect((await costs(app, thisMonth())).direct).toEqual({ payments: 0, amount: 0, fees: 0 });
  });
});
