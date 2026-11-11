import { createHmac } from 'node:crypto';
import { createApplication, Application } from '../app';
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

interface Account {
  id: string;
  token: string;
}

interface Donation {
  id: string;
  amount: number;
  bookingId: string | null;
  public: boolean;
  name: string | null;
  status: 'pending' | 'paid' | 'failed';
  payUrl: string;
  fee: number;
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

/** A started server on the database, with payments set up on `provider` unless none is given, and `ADMIN` as administrator. */
async function start(provider?: FakeProvider): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    jobsIntervalSeconds: 60,
    adminEmails: ADMIN,
    ...(provider === undefined
      ? {}
      : { paymentProviderUrl: provider.url, paymentProviderKey: KEY, paymentWebhookSecret: SECRET }),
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

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const traveller = (app: Application, email = 'guest@example.com') => account(app, email, ['traveller']);

async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** A confirmed booking of `booker` at `listingId`, for the nights from 10 to 13 days from now. */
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

/** Gives a donation as `giver` and answers its id, expecting it to be made. */
async function give(app: Application, giver: Account, body: unknown): Promise<string> {
  const response = await send(app, 'POST', '/donations', body, giver.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function read(app: Application, id: string, as: Account): Promise<Donation> {
  const response = await send(app, 'GET', `/donations/${id}`, undefined, as.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Donation;
}

/** The payment the provider holds for a donation: the provider's id of it, found by the payment's reference. */
function providerPaymentOf(provider: FakeProvider, donationId: string) {
  const payment = [...provider.payments.values()].find(p => p.reference === `donation:${donationId}`);
  expect(payment).toBeDefined();
  return payment!;
}

const paymentAsks = (provider: FakeProvider) =>
  provider.requests.filter(request => request.method === 'POST' && request.path === '/payments');

const today = () => new Date().toISOString().slice(0, 10);

describe('giving a donation', () => {
  it('asks the provider for a payment of the amount, referenced by the donation, and answers the donation with its pay address', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const giver = await traveller(app);

    const id = await give(app, giver, { amount: 500 });

    expect(paymentAsks(provider)).toHaveLength(1);
    const asked = paymentAsks(provider)[0];
    expect(asked.body).toEqual({ amount: 500, reference: `donation:${id}`, currency: 'EUR' });
    expect(asked.headers['idempotency-key']).toBe(id);
    expect(await read(app, id, giver)).toEqual({
      id,
      amount: 500,
      bookingId: null,
      public: false,
      name: null,
      status: 'pending',
      payUrl: providerPaymentOf(provider, id).payUrl,
      fee: 0,
    });
  });

  it('refuses an amount under 100 cents, or one that is not a whole number of cents (400), and asks the provider nothing', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const giver = await traveller(app);
    for (const amount of [0, 99, 100.5, '500', null]) {
      expect((await send(app, 'POST', '/donations', { amount }, giver.token)).status).toBe(400);
    }
    expect((await send(app, 'POST', '/donations', {}, giver.token)).status).toBe(400);
    expect(paymentAsks(provider)).toHaveLength(0);
    await give(app, giver, { amount: 100 });
    expect(paymentAsks(provider)).toHaveLength(1);
  });

  it('keeps a public donation with its name, and a donation that is not public with a name of null', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const giver = await traveller(app);

    const shown = await give(app, giver, { amount: 1000, public: true, name: 'Ana Silva' });
    expect(await read(app, shown, giver)).toMatchObject({ public: true, name: 'Ana Silva' });

    const hidden = await give(app, giver, { amount: 1000, public: false, name: 'Ana Silva' });
    expect(await read(app, hidden, giver)).toMatchObject({ public: false, name: null });

    const defaulted = await give(app, giver, { amount: 1000 });
    expect(await read(app, defaulted, giver)).toMatchObject({ public: false, name: null });
  });

  it('refuses a public donation whose name is missing, only spaces, or over 100 characters (400)', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const giver = await traveller(app);
    const bad = [
      { amount: 500, public: true },
      { amount: 500, public: true, name: null },
      { amount: 500, public: true, name: '' },
      { amount: 500, public: true, name: '   ' },
      { amount: 500, public: true, name: 'x'.repeat(101) },
    ];
    for (const body of bad) {
      expect((await send(app, 'POST', '/donations', body, giver.token)).status).toBe(400);
    }
    expect(paymentAsks(provider)).toHaveLength(0);
    await give(app, giver, { amount: 500, public: true, name: 'x'.repeat(100) });
  });

  it('counts a name by its characters, so a 100-character name with accents is kept', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const giver = await traveller(app);
    const name = 'é'.repeat(100);
    const id = await give(app, giver, { amount: 500, public: true, name });
    expect(await read(app, id, giver)).toMatchObject({ name });
    expect(
      (await send(app, 'POST', '/donations', { amount: 500, public: true, name: 'é'.repeat(101) }, giver.token)).status,
    ).toBe(400);
  });

  it('names a booking of the donor, which the donation then shows, and changes nothing of the booking', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const host = await account(app, 'host@example.com', ['host']);
    const giver = await traveller(app);
    const listing = await published(app, host);
    const booking = await bookingOf(app, giver, listing);
    const before = await (await send(app, 'GET', `/bookings/${booking}`, undefined, giver.token)).json();

    const id = await give(app, giver, { amount: 2000, bookingId: booking });

    expect(await read(app, id, giver)).toMatchObject({ bookingId: booking });
    expect(await (await send(app, 'GET', `/bookings/${booking}`, undefined, giver.token)).json()).toEqual(before);
  });

  it('refuses a booking that is not the donor’s (403), and one that is not visible to the donor (404)', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const host = await account(app, 'host@example.com', ['host']);
    const booker = await traveller(app, 'booker@example.com');
    const giver = await traveller(app, 'giver@example.com');
    const listing = await published(app, host);
    const booking = await bookingOf(app, booker, listing);

    const notTheirs = await send(app, 'POST', '/donations', { amount: 500, bookingId: booking }, giver.token);
    expect(notTheirs.status).toBe(404);
    const hostOfIt = await send(app, 'POST', '/donations', { amount: 500, bookingId: booking }, host.token);
    expect(hostOfIt.status).toBe(403);
    const unknown = await send(app, 'POST', '/donations', { amount: 500, bookingId: 'no-such-booking' }, giver.token);
    expect(unknown.status).toBe(404);
    expect(paymentAsks(provider)).toHaveLength(0);
  });

  it('is refused (409) on a server with no payment provider, and keeps nothing', async () => {
    const app = await start();
    const giver = await traveller(app);
    expect((await send(app, 'POST', '/donations', { amount: 500 }, giver.token)).status).toBe(409);
    expect(await (await send(app, 'GET', '/donations/mine', undefined, giver.token)).json()).toEqual([]);
  });

  it('is refused (424) when the provider does not answer, and keeps no donation', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const giver = await traveller(app);
    provider.mode = 'down';
    expect((await send(app, 'POST', '/donations', { amount: 500 }, giver.token)).status).toBe(424);
    provider.mode = 'opened-then-down';
    expect((await send(app, 'POST', '/donations', { amount: 500 }, giver.token)).status).toBe(424);
    provider.mode = 'ok';
    expect(await (await send(app, 'GET', '/donations/mine', undefined, giver.token)).json()).toEqual([]);
  });

  it('is refused (401) to anyone not signed in', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    expect((await send(app, 'POST', '/donations', { amount: 500 })).status).toBe(401);
    expect(paymentAsks(provider)).toHaveLength(0);
  });

  it('asks the provider once per donation: a server killed and started again gives the same payment, and asks nothing more', async () => {
    const provider = await providerAt();
    const first = await start(provider);
    const giver = await traveller(first);
    const id = await give(first, giver, { amount: 700 });
    const before = await read(first, id, giver);
    await first.stop();
    started.splice(0);

    const second = await start(provider);
    expect(await read(second, id, giver)).toEqual(before);
    expect(paymentAsks(provider)).toHaveLength(1);
  });
});

describe('a donation paid or failed', () => {
  it('is paid, with the fee the provider took, when the provider says the payment succeeded', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const giver = await traveller(app);
    const id = await give(app, giver, { amount: 1500 });

    expect(await succeed(app, providerPaymentOf(provider, id).id, 45)).toBe(200);

    expect(await read(app, id, giver)).toMatchObject({ status: 'paid', fee: 45 });
  });

  it('counts a repeated webhook once, and a paid donation stays paid when a failure follows', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const giver = await traveller(app);
    const id = await give(app, giver, { amount: 1500 });
    const paymentId = providerPaymentOf(provider, id).id;

    expect(await succeed(app, paymentId, 45, 'evt_once')).toBe(200);
    expect(await succeed(app, paymentId, 99, 'evt_once')).toBe(200);
    expect(await fail(app, paymentId, 'evt_later_failure')).toBe(200);

    expect(await read(app, id, giver)).toMatchObject({ status: 'paid', fee: 45 });
  });

  it('is failed when the provider says the payment failed, and a new donation may then be given', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const giver = await traveller(app);
    const id = await give(app, giver, { amount: 1500 });
    const paymentId = providerPaymentOf(provider, id).id;

    expect(await fail(app, paymentId)).toBe(200);
    expect(await read(app, id, giver)).toMatchObject({ status: 'failed', fee: 0 });
    // A failed donation is final: a later success for the same payment changes nothing.
    expect(await succeed(app, paymentId, 45)).toBe(200);
    expect(await read(app, id, giver)).toMatchObject({ status: 'failed', fee: 0 });

    const again = await give(app, giver, { amount: 1500 });
    expect(again).not.toBe(id);
    expect(await read(app, again, giver)).toMatchObject({ status: 'pending' });
  });
});

describe('a donation is never a booking’s money', () => {
  it('leaves the booking it names unpaid, and makes no receipt', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const host = await account(app, 'host@example.com', ['host']);
    const giver = await traveller(app);
    const listing = await published(app, host);
    const booking = await bookingOf(app, giver, listing);
    const total = (await (await send(app, 'GET', `/bookings/${booking}`, undefined, giver.token)).json()).total;

    const id = await give(app, giver, { amount: 900, bookingId: booking });
    expect(await succeed(app, providerPaymentOf(provider, id).id, 27)).toBe(200);

    const after = await (await send(app, 'GET', `/bookings/${booking}`, undefined, giver.token)).json();
    expect(after.total).toBe(total);
    expect(after.payment).toMatchObject({ status: 'due', amount: total, fee: 0, refunded: 0 });
    expect(await (await send(app, 'GET', '/receipts/mine', undefined, giver.token)).json()).toEqual([]);
  });
});

describe('reconciling a day with a paid donation', () => {
  it('counts its charge and its fee under its reference, so they match the provider’s', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const giver = await traveller(app);
    const id = await give(app, giver, { amount: 1500 });
    expect(await succeed(app, providerPaymentOf(provider, id).id, 45)).toBe(200);
    const at = new Date().toISOString();
    provider.transactions.push(
      { id: 'txn_1', type: 'charge', amount: 1500, currency: 'EUR', reference: `donation:${id}`, object: 'pay_1', at },
      { id: 'txn_2', type: 'fee', amount: -45, currency: 'EUR', reference: `donation:${id}`, object: 'pay_1', at },
    );

    const response = await send(app, 'GET', `/admin/reconciliation?date=${today()}`, undefined, admin.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ date: today(), matched: 2, mismatches: [] });
  });

  it('reports a donation the provider has no such charge for as a mismatch', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    const giver = await traveller(app);
    const id = await give(app, giver, { amount: 1500 });
    expect(await succeed(app, providerPaymentOf(provider, id).id, 0)).toBe(200);

    const response = await send(app, 'GET', `/admin/reconciliation?date=${today()}`, undefined, admin.token);
    expect(await response.json()).toEqual({
      date: today(),
      matched: 0,
      mismatches: [{ type: 'charge', reference: `donation:${id}`, currency: 'EUR', provider: null, openstay: 1500 }],
    });
  });
});

describe('reading a donation', () => {
  it('lets the donor read their donation, and answers 404 to anyone else or for an unknown id', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const giver = await traveller(app, 'giver@example.com');
    const other = await traveller(app, 'other@example.com');
    const id = await give(app, giver, { amount: 500 });

    expect((await send(app, 'GET', `/donations/${id}`, undefined, other.token)).status).toBe(404);
    expect((await send(app, 'GET', '/donations/no-such-donation', undefined, giver.token)).status).toBe(404);
    expect((await send(app, 'GET', `/donations/${id}`)).status).toBe(401);
  });

  it('lists the donor’s donations, the most recent first, and none of anyone else’s', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const giver = await traveller(app, 'giver@example.com');
    const other = await traveller(app, 'other@example.com');
    const first = await give(app, giver, { amount: 500 });
    const second = await give(app, giver, { amount: 600, public: true, name: 'Ana' });
    await give(app, other, { amount: 700 });

    const mine = (await (await send(app, 'GET', '/donations/mine', undefined, giver.token)).json()) as Donation[];
    expect(mine.map(donation => donation.id)).toEqual([second, first]);
    expect(mine[0]).toEqual({
      id: second,
      amount: 600,
      bookingId: null,
      public: true,
      name: 'Ana',
      status: 'pending',
      payUrl: providerPaymentOf(provider, second).payUrl,
      fee: 0,
    });
    expect((await send(app, 'GET', '/donations/mine')).status).toBe(401);
  });
});

describe('the public donors of a month (request 81)', () => {
  const thisMonth = () => new Date().toISOString().slice(0, 7);

  it('lists a month’s paid public donations as a name and an amount, the largest first, and of two of the same amount the one paid first', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const giver = await traveller(app);
    const first = await give(app, giver, { amount: 1000, public: true, name: 'Zoe' });
    const big = await give(app, giver, { amount: 2500, public: true, name: 'Bo' });
    const second = await give(app, giver, { amount: 1000, public: true, name: 'Abe' });
    const hidden = await give(app, giver, { amount: 5000 });
    await give(app, giver, { amount: 9000, public: true, name: 'Pending' });
    const failed = await give(app, giver, { amount: 9500, public: true, name: 'Failed' });

    expect(await succeed(app, providerPaymentOf(provider, first).id, 10)).toBe(200);
    expect(await succeed(app, providerPaymentOf(provider, hidden).id, 10)).toBe(200);
    expect(await succeed(app, providerPaymentOf(provider, big).id, 10)).toBe(200);
    expect(await succeed(app, providerPaymentOf(provider, second).id, 10)).toBe(200);
    expect(await fail(app, providerPaymentOf(provider, failed).id)).toBe(200);

    const response = await send(app, 'GET', `/donors?month=${thisMonth()}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      { name: 'Bo', amount: 2500 },
      { name: 'Zoe', amount: 1000 },
      { name: 'Abe', amount: 1000 },
    ]);
  });

  it('lists each donation on its own, so two donations under the same name are two entries', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const giver = await traveller(app);
    const one = await give(app, giver, { amount: 700, public: true, name: 'Ana' });
    const two = await give(app, giver, { amount: 700, public: true, name: 'Ana' });
    expect(await succeed(app, providerPaymentOf(provider, one).id, 10)).toBe(200);
    expect(await succeed(app, providerPaymentOf(provider, two).id, 10)).toBe(200);

    const response = await send(app, 'GET', `/donors?month=${thisMonth()}`);
    expect(await response.json()).toEqual([
      { name: 'Ana', amount: 700 },
      { name: 'Ana', amount: 700 },
    ]);
  });

  it('answers an empty list for a month with none, and 400 without a valid month', async () => {
    const app = await start();

    const none = await send(app, 'GET', '/donors?month=1999-01');
    expect(none.status).toBe(200);
    expect(await none.json()).toEqual([]);

    expect((await send(app, 'GET', '/donors')).status).toBe(400);
    expect((await send(app, 'GET', '/donors?month=2026-13')).status).toBe(400);
    expect((await send(app, 'GET', '/donors?month=2026-1')).status).toBe(400);
    expect((await send(app, 'GET', '/donors?month=june')).status).toBe(400);
  });

  it('dates a donation by OpenStay’s clock when the provider says it succeeded, not by the webhook’s time', async () => {
    const provider = await providerAt();
    // Forty days on is always another month, so the clock's month and the machine's month differ.
    const app = await createApplication({
      databaseUrl,
      jobsIntervalSeconds: 60,
      adminEmails: ADMIN,
      paymentProviderUrl: provider.url,
      paymentProviderKey: KEY,
      paymentWebhookSecret: SECRET,
      clockOffsetDays: 40,
    });
    await app.start(0);
    started.push(app);
    const giver = await traveller(app);
    const id = await give(app, giver, { amount: 1500, public: true, name: 'Ivy' });
    expect(await succeed(app, providerPaymentOf(provider, id).id, 10)).toBe(200);

    const clockMonth = new Date(Date.now() + 40 * DAY_MS).toISOString().slice(0, 7);
    expect(await (await send(app, 'GET', `/donors?month=${clockMonth}`)).json()).toEqual([
      { name: 'Ivy', amount: 1500 },
    ]);
    expect(await (await send(app, 'GET', `/donors?month=${thisMonth()}`)).json()).toEqual([]);
  });

  it('changes no search, listing or booking, whoever gave and whatever they gave', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const host = await account(app, 'host@example.com', ['host']);
    const guest = await traveller(app);
    const listingId = await published(app, host);
    await published(app, await account(app, 'other@example.com', ['host']));
    const bookingId = await bookingOf(app, guest, listingId);

    const before = await snapshot(app, guest, listingId, bookingId);

    const byHost = await give(app, host, { amount: 90000, public: true, name: 'Hal' });
    const byBooking = await give(app, guest, { amount: 50000, bookingId, public: true, name: 'Gus' });
    const plain = await give(app, guest, { amount: 100 });
    await give(app, guest, { amount: 700, bookingId });
    expect(await succeed(app, providerPaymentOf(provider, byHost).id, 5)).toBe(200);
    expect(await succeed(app, providerPaymentOf(provider, byBooking).id, 5)).toBe(200);
    expect(await succeed(app, providerPaymentOf(provider, plain).id, 5)).toBe(200);

    expect(await snapshot(app, guest, listingId, bookingId)).toEqual(before);
  });
});

/** What a search (in both orders), a listing and a booking answer, with their statuses: all of it must stay the same. */
async function snapshot(app: Application, guest: Account, listingId: string, bookingId: string) {
  const found = await send(app, 'GET', '/listings?city=Lisbon');
  const rated = await send(app, 'GET', '/listings?city=Lisbon&sort=rating');
  const listing = await send(app, 'GET', `/listings/${listingId}`);
  const booking = await send(app, 'GET', `/bookings/${bookingId}`, undefined, guest.token);
  expect([found.status, rated.status, listing.status, booking.status]).toEqual([200, 200, 200, 200]);
  return {
    found: [found.headers.get('x-order'), await found.json()],
    rated: [rated.headers.get('x-order'), await rated.json()],
    listing: await listing.json(),
    booking: await booking.json(),
  };
}
