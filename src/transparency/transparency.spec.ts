import { createHmac } from 'node:crypto';
import { Application, createApplication } from '../app';
import { testDatabase } from '../testing/database';
import { FakeProvider, startFakeProvider } from '../payments/fake-provider';
import { costPerBooking } from './transparency';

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

interface Account {
  id: string;
  token: string;
}

interface Entry {
  id: string;
  at: string;
  adminId: string;
  action: string;
  subjectId: string;
  note: string | null;
}

interface Indicators {
  month: string;
  bookings: number;
  providerFees: number;
  donations: number;
  runningCosts: number;
  costPerBooking: number | null;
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

async function providerAt(): Promise<FakeProvider> {
  const provider = await startFakeProvider(KEY);
  providers.push(provider);
  return provider;
}

/**
 * A started server on the database, with administrator `ADMIN`, payments set up on `provider` unless none is given, and OpenStay's clock
 * moved `clockOffsetDays` days from the machine's. A booking request waits up to 90 days, so a clock moved forward does not expire it.
 */
async function start(provider?: FakeProvider, clockOffsetDays = 0): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    jobsIntervalSeconds: 60,
    adminEmails: ADMIN,
    bookingRequestTtlSeconds: 90 * 86_400,
    clockOffsetDays,
    ...(provider === undefined
      ? {}
      : { paymentProviderUrl: provider.url, paymentProviderKey: KEY, paymentWebhookSecret: SECRET }),
  });
  await app.start(0);
  started.push(app);
  return app;
}

/** Stops the server and starts it again on the same database, with the clock moved to `clockOffsetDays`. */
async function moveClock(app: Application, provider: FakeProvider, clockOffsetDays: number): Promise<Application> {
  started.splice(started.indexOf(app), 1);
  await app.stop();
  return start(provider, clockOffsetDays);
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

async function published(app: Application, owner: Account, mode: 'instant' | 'request' = 'instant'): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  if (mode === 'request') {
    expect((await send(app, 'PUT', `/listings/${id}/booking-mode`, { mode: 'request' }, owner.token)).status).toBe(200);
  }
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** A booking of `booker` at `listingId`, for the three nights from `fromDays` days after the machine's today. Answers its id. */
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

/** A webhook as the provider sends it, signed at `created` (now by default). */
async function deliver(
  app: Application,
  event: { id: string; type: string; data: object },
  created = nowSeconds(),
): Promise<number> {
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

const fail = (app: Application, paymentId: string, eventId = `evt_${paymentId}_failed`) =>
  deliver(app, { id: eventId, type: 'payment.failed', data: { id: paymentId, reason: 'declined' } });

/** The provider's id of the payment OpenStay asked for `reference` (a booking's id, or `donation:<id>`). */
function providerPaymentOf(provider: FakeProvider, reference: string): string {
  const payment = [...provider.payments.values()].find(p => p.reference === reference);
  expect(payment).toBeDefined();
  return payment!.id;
}

/** Pays a booking as its traveller: OpenStay asks the provider for its payment. Answers the provider's id of the payment. */
async function payBooking(
  app: Application,
  provider: FakeProvider,
  traveller: Account,
  bookingId: string,
): Promise<string> {
  const response = await send(app, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller.token);
  expect(response.status).toBe(201);
  return providerPaymentOf(provider, bookingId);
}

/** Gives a donation as `giver` and answers its id, expecting it to be made. */
async function give(app: Application, giver: Account, body: unknown): Promise<string> {
  const response = await send(app, 'POST', '/donations', body, giver.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function indicators(app: Application, month: string): Promise<Indicators> {
  const response = await send(app, 'GET', `/transparency?month=${month}`);
  expect(response.status).toBe(200);
  return (await response.json()) as Indicators;
}

async function setRunningCosts(app: Application, token: string | undefined, month: string, amount: number) {
  return send(app, 'PUT', `/admin/running-costs/${month}`, { amount }, token);
}

describe('the indicators of a month', () => {
  it('reads zeros, and no cost per booking, for a month nothing happened in, signed out', async () => {
    const app = await start();

    const response = await send(app, 'GET', '/transparency?month=2001-01');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      month: '2001-01',
      bookings: 0,
      providerFees: 0,
      otherProviderFees: [],
      donations: 0,
      runningCosts: 0,
      costPerBooking: null,
    });
  });

  it('refuses a month that is not YYYY-MM, and a request without one, for the page', async () => {
    const app = await start();

    expect((await send(app, 'GET', '/transparency')).status).toBe(400);
    expect((await send(app, 'GET', '/transparency?month=2026-13')).status).toBe(400);
    expect((await send(app, 'GET', '/transparency?month=2026-00')).status).toBe(400);
    expect((await send(app, 'GET', '/transparency?month=2026-1')).status).toBe(400);
    expect((await send(app, 'GET', '/transparency?month=june')).status).toBe(400);
  });

  it('counts a booking confirmed at once in the month it was confirmed, and keeps it there when it is cancelled', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookingFrom(app, guest, listingId, 10);

    expect((await indicators(app, thisMonth())).bookings).toBe(1);

    expect((await send(app, 'POST', `/bookings/${bookingId}/cancel`, undefined, guest.token)).status).toBe(200);
    expect((await indicators(app, thisMonth())).bookings).toBe(1);
  });

  it('counts a request in the month its host accepted it, not the month it was made', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const bookingId = await bookingFrom(app, guest, listingId, 10);
    expect((await indicators(app, thisMonth())).bookings).toBe(0);

    // Forty days on, the host accepts: the confirmation is dated by OpenStay's clock at that time.
    const later = await moveClock(app, provider, 40);
    expect((await send(later, 'POST', `/bookings/${bookingId}/accept`, undefined, owner.token)).status).toBe(200);

    expect((await indicators(later, thisMonth())).bookings).toBe(0);
    expect((await indicators(later, monthAfter(40))).bookings).toBe(1);
  });

  it('dates a payment by the month OpenStay learned it succeeded, whatever time the webhook carries', async () => {
    const provider = await providerAt();
    // Forty days on, the booking is paid and the provider's success is learned: the webhook itself is dated now.
    const app = await start(provider, 40);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookingFrom(app, guest, listingId, 50);
    const payment = await payBooking(app, provider, guest, bookingId);
    expect(await succeed(app, payment, 1234)).toBe(200);

    expect((await indicators(app, monthAfter(40))).providerFees).toBe(1234);
    expect((await indicators(app, thisMonth())).providerFees).toBe(0);
  });

  it('counts a repeated success once, and nothing for a payment that failed', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const paidBooking = await bookingFrom(app, guest, listingId, 10);
    const failedBooking = await bookingFrom(app, guest, listingId, 20);
    const paid = await payBooking(app, provider, guest, paidBooking);
    const failed = await payBooking(app, provider, guest, failedBooking);

    expect(await succeed(app, paid, 300)).toBe(200);
    expect(await succeed(app, paid, 300, 'evt_again')).toBe(200);
    expect(await fail(app, failed)).toBe(200);

    expect(await indicators(app, thisMonth())).toMatchObject({ providerFees: 300 });
  });

  it('counts a donation paid in the month, its amount before the provider’s fee, and its fee among the provider’s fees', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const giver = await traveller(app);
    const id = await give(app, giver, { amount: 1500 });
    expect(await succeed(app, providerPaymentOf(provider, `donation:${id}`), 45)).toBe(200);

    expect(await indicators(app, thisMonth())).toMatchObject({ donations: 1500, providerFees: 45 });
  });

  it('keeps the running costs entered for the month, and reads the cost per booking of it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookingFrom(app, guest, listingId, 10);
    const payment = await payBooking(app, provider, guest, bookingId);
    expect(await succeed(app, payment, 1234)).toBe(200);
    const admin = await administrator(app);
    expect((await setRunningCosts(app, admin.token, thisMonth(), 50000)).status).toBe(200);

    expect(await indicators(app, thisMonth())).toEqual({
      month: thisMonth(),
      bookings: 1,
      providerFees: 1234,
      otherProviderFees: [],
      donations: 0,
      runningCosts: 50000,
      costPerBooking: 51234,
    });
  });

  it('shows no private thing: only the six numbers of the month', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await bookingFrom(app, guest, listingId, 10);

    const read = await indicators(app, thisMonth());

    expect(Object.keys(read).sort()).toEqual(
      ['bookings', 'costPerBooking', 'donations', 'month', 'otherProviderFees', 'providerFees', 'runningCosts'].sort(),
    );
  });
});

describe('entering running costs', () => {
  it('lets an administrator enter a month’s running costs, and entering them again replaces them', async () => {
    const app = await start();
    const admin = await administrator(app);

    const first = await setRunningCosts(app, admin.token, '2026-10', 50000);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ month: '2026-10', runningCosts: 50000 });
    expect((await indicators(app, '2026-10')).runningCosts).toBe(50000);

    expect((await setRunningCosts(app, admin.token, '2026-10', 0)).status).toBe(200);
    expect((await indicators(app, '2026-10')).runningCosts).toBe(0);
    expect((await indicators(app, '2026-11')).runningCosts).toBe(0);
  });

  it('answers 401 to anyone signed out and 403 to anyone else, before the body is read', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);

    expect((await setRunningCosts(app, undefined, thisMonth(), 100)).status).toBe(401);
    expect((await send(app, 'PUT', `/admin/running-costs/${thisMonth()}`, { amount: 100 })).status).toBe(401);
    expect((await setRunningCosts(app, owner.token, thisMonth(), 100)).status).toBe(403);
    expect((await setRunningCosts(app, guest.token, thisMonth(), 100)).status).toBe(403);
    expect(
      (await send(app, 'PUT', `/admin/running-costs/${thisMonth()}`, { amount: 'many' }, guest.token)).status,
    ).toBe(403);
    expect((await indicators(app, thisMonth())).runningCosts).toBe(0);
  });

  it('refuses a month that is not YYYY-MM and an amount that is not whole cents, 0 or more, keeping nothing', async () => {
    const app = await start();
    const admin = await administrator(app);

    expect((await setRunningCosts(app, admin.token, '2026-13', 100)).status).toBe(400);
    expect((await setRunningCosts(app, admin.token, 'june', 100)).status).toBe(400);
    expect((await setRunningCosts(app, admin.token, '2026-10', -1)).status).toBe(400);
    expect((await setRunningCosts(app, admin.token, '2026-10', 1.5)).status).toBe(400);
    expect((await send(app, 'PUT', '/admin/running-costs/2026-10', { amount: '100' }, admin.token)).status).toBe(400);
    expect((await send(app, 'PUT', '/admin/running-costs/2026-10', {}, admin.token)).status).toBe(400);

    expect((await indicators(app, '2026-10')).runningCosts).toBe(0);
    expect(await (await send(app, 'GET', '/admin/audit?subjectId=2026-10', undefined, admin.token)).json()).toEqual([]);
  });

  it('writes each entry to the audit log, oldest first, about its month', async () => {
    const app = await start();
    const admin = await administrator(app);

    await setRunningCosts(app, admin.token, '2026-10', 50000);
    await setRunningCosts(app, admin.token, '2026-10', 60000);

    const response = await send(app, 'GET', '/admin/audit?subjectId=2026-10', undefined, admin.token);
    expect(response.status).toBe(200);
    const entries = (await response.json()) as Entry[];
    expect(entries).toHaveLength(2);
    for (const entry of entries) {
      expect(entry).toMatchObject({ action: 'running-costs-set', subjectId: '2026-10', adminId: admin.id, note: null });
      expect(entry.id).toEqual(expect.any(String));
      expect(entry.at).toEqual(expect.any(String));
    }
    expect(entries[0].at <= entries[1].at).toBe(true);
  });
});

describe('the cost per booking', () => {
  it('is the running costs and the provider’s fees over the bookings, rounded half up to the cent, and null with no booking', () => {
    expect(costPerBooking(50_000, 1_234, 40)).toBe(1_281);
    expect(costPerBooking(1, 0, 2)).toBe(1);
    expect(costPerBooking(5, 0, 2)).toBe(3);
    expect(costPerBooking(4, 0, 2)).toBe(2);
    expect(costPerBooking(0, 0, 3)).toBe(0);
    expect(costPerBooking(51_234, 0, 1)).toBe(51_234);
    expect(costPerBooking(50_000, 1_234, 0)).toBeNull();
  });
});
