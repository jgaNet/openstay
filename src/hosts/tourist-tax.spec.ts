import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication, Application } from '../app';
import { FakeProvider, ReceivedRequest, startFakeProvider } from '../payments/fake-provider';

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

interface Account {
  id: string;
  token: string;
}

interface Collected {
  city: string;
  collected: number;
}

interface Stay {
  id: string;
  total: number;
  tax: number;
  paymentId: string;
}

let directory: string;
const started: Application[] = [];
const providers: FakeProvider[] = [];
const savedEnvironment: Record<string, string | undefined> = {};

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-tourist-tax-collected-'));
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

/** The month, `YYYY-MM`, of the date `days` after today. */
const monthOf = (days: number) => daysFromToday(days).slice(0, 7);

/** The stays of these tests check in on day 10 from today; a stay checking in on day 41 is in another month. */
const IN_MONTH = 10;
const OTHER_MONTH = 41;

async function start(provider: FakeProvider, options: { paymentTtlSeconds?: number } = {}): Promise<Application> {
  const app = await createApplication({
    databasePath: databasePath(),
    paymentProviderUrl: provider.url,
    paymentProviderKey: KEY,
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

/** A published listing of the host in `city`, whose tourist tax is `perGuestPerNight` cents (0 for none). */
async function published(app: Application, owner: Account, city: string, perGuestPerNight: number): Promise<string> {
  const created = await send(
    app,
    'POST',
    '/listings',
    {
      title: 'Harbour loft',
      city,
      capacity: 2,
      nightlyPrice: 12000,
      cleaningFee: 2500,
      cancellationPolicy: 'moderate',
    },
    owner.token,
  );
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight }, owner.token)).status).toBe(200);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Books a three-night stay of the listing for two guests, checking in `checkIn` days from today. Answers the booking's id. */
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

/**
 * A stay in `city` at `perGuestPerNight` cents of tax, booked and paid through the provider (not yet succeeded). Its tax is two
 * guests for three nights.
 */
async function paidStay(
  app: Application,
  provider: FakeProvider,
  owner: Account,
  guest: Account,
  { city = 'Lisbon', rate = 350, checkIn = IN_MONTH } = {},
): Promise<Stay> {
  const listingId = await published(app, owner, city, rate);
  const id = await bookingOf(app, guest, listingId, checkIn);
  const booked = (await (await send(app, 'GET', `/bookings/${id}`, undefined, guest.token)).json()) as {
    total: number;
  };
  expect((await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token)).status).toBe(201);
  const paymentId = [...provider.payments.values()].at(-1)!.id;
  return { id, total: booked.total, tax: 2 * 3 * rate, paymentId };
}

/** A webhook body as the provider sends it: an event of the type, about the data, created now. */
function eventBody(type: string, data: object): string {
  return JSON.stringify({
    id: `evt_${Math.random().toString(36).slice(2)}`,
    type,
    created: Math.floor(Date.now() / 1000),
    data,
  });
}

/** The headers the provider sends with a body: its signature over `<t>.<body>`, keyed with the secret. */
function signed(body: string): Record<string, string> {
  const t = Math.floor(Date.now() / 1000);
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

/** The provider says the payment succeeded, with no fee. */
const succeed = (app: Application, paymentId: string) =>
  deliver(app, 'payment.succeeded', { id: paymentId, status: 'succeeded', fee: 0 });

/** The provider says the refund `id` (its own id) of the payment succeeded. */
const refunded = (app: Application, paymentId: string, id: string) =>
  deliver(app, 'refund.succeeded', { id, payment: paymentId, status: 'succeeded' });

/** The refund requests the provider received, in order. */
const refundAsks = (provider: FakeProvider): ReceivedRequest[] =>
  provider.requests.filter(request => request.method === 'POST' && request.path === '/refunds');

async function collected(app: Application, host: Account, month: string): Promise<Collected[]> {
  const response = await send(app, 'GET', `/hosts/me/tourist-tax?month=${month}`, undefined, host.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Collected[];
}

describe('the tourist tax a host collected', () => {
  it('is the tax of its paid stays, per city, in alphabetical order, and only the cities with something collected', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const porto = await paidStay(app, provider, owner, guest, { city: 'Porto', rate: 200 });
    const lisbon = await paidStay(app, provider, owner, guest, { city: 'Lisbon', rate: 350 });
    const again = await paidStay(app, provider, owner, guest, { city: 'Lisbon', rate: 350 });
    await paidStay(app, provider, owner, guest, { city: 'Faro', rate: 0 });
    for (const stay of [porto, lisbon, again]) {
      expect(await succeed(app, stay.paymentId)).toBe(200);
    }

    expect(await collected(app, owner, monthOf(IN_MONTH))).toEqual([
      { city: 'Lisbon', collected: lisbon.tax + again.tax },
      { city: 'Porto', collected: porto.tax },
    ]);
  });

  it('counts a stay by its check-in month, not when it was paid', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest, { checkIn: OTHER_MONTH });
    expect(await succeed(app, stay.paymentId)).toBe(200);

    expect(await collected(app, owner, monthOf(IN_MONTH))).toEqual([]);
    expect(await collected(app, owner, monthOf(OTHER_MONTH))).toEqual([{ city: 'Lisbon', collected: stay.tax }]);
  });

  it('counts nothing for a stay not yet paid, nor one whose payment is still under way', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    // Paid through the provider, but the provider has not yet said it succeeded.
    await paidStay(app, provider, owner, guest);
    // Confirmed, and never paid.
    await bookingOf(app, guest, await published(app, owner, 'Lisbon', 350), IN_MONTH);

    expect(await collected(app, owner, monthOf(IN_MONTH))).toEqual([]);
  });

  it('counts nothing for a payment the host declared paid, which is not through the provider', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner, 'Lisbon', 350);
    const id = await bookingOf(app, guest, listingId, IN_MONTH);
    expect((await send(app, 'POST', `/bookings/${id}/declare-paid`, undefined, owner.token)).status).toBe(200);

    expect(await collected(app, owner, monthOf(IN_MONTH))).toEqual([]);
  });

  it('counts a stay cancelled after payment only by what was not refunded of its tax', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    expect((await send(app, 'POST', `/bookings/${stay.id}/cancel`, undefined, owner.token)).status).toBe(200);
    await until(() => refundAsks(provider).length === 1);

    // The refund of the whole total is not yet succeeded, so nothing of the tax is refunded yet.
    expect(await collected(app, owner, monthOf(IN_MONTH))).toEqual([{ city: 'Lisbon', collected: stay.tax }]);

    expect(await refunded(app, stay.paymentId, [...provider.refunds.values()][0].id)).toBe(200);
    expect(await collected(app, owner, monthOf(IN_MONTH))).toEqual([]);
  });

  it('takes a host refund off the tax first, and counts nothing once the refunds reach the tax', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);
    expect(await succeed(app, stay.paymentId)).toBe(200);

    const partial = await send(
      app,
      'POST',
      `/bookings/${stay.id}/refunds`,
      { amount: 500, reason: 'a broken shower' },
      owner.token,
    );
    expect(partial.status).toBe(201);
    await until(() => refundAsks(provider).length === 1);
    expect(await refunded(app, stay.paymentId, 're_1')).toBe(200);
    expect(await collected(app, owner, monthOf(IN_MONTH))).toEqual([{ city: 'Lisbon', collected: stay.tax - 500 }]);

    const rest = await send(
      app,
      'POST',
      `/bookings/${stay.id}/refunds`,
      { amount: stay.tax, reason: 'a broken shower' },
      owner.token,
    );
    expect(rest.status).toBe(201);
    await until(() => refundAsks(provider).length === 2);
    expect(await refunded(app, stay.paymentId, 're_2')).toBe(200);
    expect(await collected(app, owner, monthOf(IN_MONTH))).toEqual([]);
  });

  it('counts nothing for a stay that lapsed: its payment that succeeds late is refunded, and not yet refunded', async () => {
    const provider = await providerAt();
    const app = await start(provider, { paymentTtlSeconds: 1 });
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);

    // The deadline passes while the payment is still under way; then the provider says it succeeded.
    await pause(1200);
    expect(await succeed(app, stay.paymentId)).toBe(200);
    await until(() => refundAsks(provider).length === 1);

    expect(await collected(app, owner, monthOf(IN_MONTH))).toEqual([]);
  });

  it('is for a host only (403 for a traveller), and shows a host the tax of its own stays only', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const stay = await paidStay(app, provider, owner, guest);
    const theirs = await paidStay(app, provider, other, guest, { city: 'Porto', rate: 900 });
    expect(await succeed(app, stay.paymentId)).toBe(200);
    expect(await succeed(app, theirs.paymentId)).toBe(200);

    const asTraveller = await send(
      app,
      'GET',
      `/hosts/me/tourist-tax?month=${monthOf(IN_MONTH)}`,
      undefined,
      guest.token,
    );
    expect(asTraveller.status).toBe(403);
    expect(await collected(app, owner, monthOf(IN_MONTH))).toEqual([{ city: 'Lisbon', collected: stay.tax }]);
    const empty = await account(app, 'empty@example.com', ['host']);
    expect(await collected(app, empty, monthOf(IN_MONTH))).toEqual([]);
  });

  it('takes a month as YYYY-MM, and refuses any other (400)', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);

    for (const query of ['', '?month=', '?month=2026-1', '?month=2026-13', '?month=2026-00', '?month=2026-11-01']) {
      const response = await send(app, 'GET', `/hosts/me/tourist-tax${query}`, undefined, owner.token);
      expect(response.status).toBe(400);
    }
  });
});
