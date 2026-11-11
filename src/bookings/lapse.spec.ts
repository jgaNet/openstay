import { createHmac } from 'node:crypto';
import { createApplication, Application } from '../app';
import { openFixture, testDatabase } from '../testing/database';
import { FakeProvider, startFakeProvider } from '../payments/fake-provider';

const PASSWORD = 'correct horse';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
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
  payment: { status: string; amount: number; fee: number; dueBy: string } | null;
}

interface HistoryEntry {
  status: string;
  by: string | null;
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

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

interface StartOptions {
  paymentTtlSeconds?: number;
  jobsIntervalSeconds?: number;
  paymentProviderUrl?: string;
  paymentProviderKey?: string;
  paymentWebhookSecret?: string;
}

async function start(options: StartOptions = {}): Promise<Application> {
  const app = await createApplication({ databaseUrl, ...options });
  await app.start(0);
  started.push(app);
  return app;
}

/** A started server with a provider and a webhook secret, the way payments are set up on a server. */
async function withPayments(options: StartOptions = {}): Promise<{ app: Application; provider: FakeProvider }> {
  const provider = await startFakeProvider(KEY);
  providers.push(provider);
  const app = await start({
    paymentProviderUrl: provider.url,
    paymentProviderKey: KEY,
    paymentWebhookSecret: SECRET,
    ...options,
  });
  return { app, provider };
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

const host = (app: Application) => account(app, 'host@example.com', ['host']);
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);

/** A published listing of the host, in the booking mode given (`instant` until the host says otherwise). */
async function published(app: Application, owner: Account, mode: 'instant' | 'request' = 'instant'): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  if (mode !== 'instant') {
    expect((await send(app, 'PUT', `/listings/${id}/booking-mode`, { mode }, owner.token)).status).toBe(200);
  }
  return id;
}

/** Asks for a stay from `from` to `to` (nights from now), books the quote, and answers the booking's id. */
async function bookingOf(app: Application, booker: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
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

async function historyOf(app: Application, id: string, viewer: Account): Promise<HistoryEntry[]> {
  const response = await send(app, 'GET', `/bookings/${id}/history`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as HistoryEntry[];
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

describe('an unpaid booking lapses at its deadline', () => {
  it('reads as confirmed and due past its deadline until the sweep: reads derive no lapse and store nothing', async () => {
    // The background run is far away: nothing stores the lapse, so nothing shows it.
    const app = await start({ paymentTtlSeconds: 1, jobsIntervalSeconds: 3600 });
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));

    await pause(1200);
    const read1 = await read(app, id, guest);
    expect(read1.status).toBe('confirmed');
    expect(read1.payment?.status).toBe('due');
    expect((await historyOf(app, id, guest)).map(entry => entry.status)).not.toContain('lapsed');
    const database = await openFixture(databaseUrl);
    const row = (await database.prepare('SELECT status FROM bookings WHERE id = ?').get(id)) as { status: string };
    expect(row.status).toBe('confirmed');
  });

  it('reads as lapsed once the sweep stored it: it owes nothing, and its history gains a lapsed step, by nobody, at the deadline', async () => {
    const app = await start({ paymentTtlSeconds: 1, jobsIntervalSeconds: 1 });
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    const dueBy = (await read(app, id, guest)).payment!.dueBy;

    await pause(2500);
    const lapsed = await read(app, id, guest);
    expect(lapsed.status).toBe('lapsed');
    expect(lapsed.payment).toBeNull();
    const history = await historyOf(app, id, guest);
    expect(history.at(-1)).toEqual({ status: 'lapsed', by: null, at: dueBy });
  });

  it('is no longer cancelled, changed or paid: each is refused (409), and the booking stays lapsed', async () => {
    const { app } = await withPayments({ paymentTtlSeconds: 1, jobsIntervalSeconds: 1 });
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));

    await pause(2500);
    expect((await send(app, 'POST', `/bookings/${id}/cancel`, undefined, guest.token)).status).toBe(409);
    const changed = await send(
      app,
      'POST',
      `/bookings/${id}/change-dates`,
      { checkIn: daysFromToday(20), checkOut: daysFromToday(22) },
      guest.token,
    );
    expect(changed.status).toBe(409);
    expect((await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token)).status).toBe(409);
    expect((await read(app, id, guest)).status).toBe('lapsed');
  });

  it('frees its nights: another traveller may book them as soon as the booking lapses', async () => {
    const app = await start({ paymentTtlSeconds: 1, jobsIntervalSeconds: 1 });
    const owner = await host(app);
    const listingId = await published(app, owner);
    const first = await traveller(app, 'first@example.com');
    await bookingOf(app, first, listingId);
    const second = await traveller(app, 'second@example.com');

    // The nights are taken while the booking is due.
    const quote = {
      listingId,
      checkIn: daysFromToday(10),
      checkOut: daysFromToday(13),
      guests: 2,
    };
    expect((await send(app, 'POST', '/quotes', quote, second.token)).status).toBe(409);

    await pause(2500);
    await bookingOf(app, second, listingId);
  });

  it('is lapsed by the background run without anyone reading it, and the lapse is kept', async () => {
    const app = await start({ paymentTtlSeconds: 1, jobsIntervalSeconds: 1 });
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));

    // Nobody reads the booking: only the background run can lapse it. Wait for the run after the deadline.
    await pause(2500);
    const database = await openFixture(databaseUrl);
    try {
      const row = (await database.prepare('SELECT status FROM bookings WHERE id = ?').get(id)) as { status: string };
      expect(row.status).toBe('lapsed');
      const entries = (await database
        .prepare("SELECT status, by_account FROM booking_history WHERE booking_id = ? AND status = 'lapsed'")
        .all(id)) as { status: string; by_account: string | null }[];
      expect(entries).toEqual([{ status: 'lapsed', by_account: null }]);
    } finally {
    }
  });

  it('stays lapsed after the application restarts, whatever its deadline now', async () => {
    const first = await start({ paymentTtlSeconds: 1, jobsIntervalSeconds: 1 });
    const owner = await host(first);
    const guest = await traveller(first);
    const id = await bookingOf(first, guest, await published(first, owner));
    await pause(2500);
    expect((await read(first, id, guest)).status).toBe('lapsed');
    await first.stop();
    started.splice(started.indexOf(first), 1);

    const restarted = await start({ paymentTtlSeconds: 86_400, jobsIntervalSeconds: 3600 });
    expect((await read(restarted, id, guest)).status).toBe('lapsed');
  });

  it('is due an hour after confirmation by default, and a request is due from the host’s acceptance', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const instant = await bookingOf(app, guest, await published(app, owner));
    const bookedAt = (await historyOf(app, instant, guest)).find(entry => entry.status === 'confirmed')!.at;
    expect(Date.parse((await read(app, instant, guest)).payment!.dueBy) - Date.parse(bookedAt)).toBe(HOUR_MS);

    const requester = await traveller(app, 'requester@example.com');
    const requested = await bookingOf(app, requester, await published(app, owner, 'request'), 20, 22);
    expect((await read(app, requested, requester)).payment).toBeNull();
    // Accepted some time after the request was made: the payment is due from the acceptance, not from the request.
    await pause(50);
    expect((await send(app, 'POST', `/bookings/${requested}/accept`, undefined, owner.token)).status).toBe(200);
    const acceptedAt = (await historyOf(app, requested, requester)).find(entry => entry.status === 'confirmed')!.at;
    const accepted = await read(app, requested, requester);
    expect(accepted.payment?.status).toBe('due');
    expect(Date.parse(accepted.payment!.dueBy) - Date.parse(acceptedAt)).toBe(HOUR_MS);
  });

  it('a booking paid before its deadline stays confirmed and paid past it', async () => {
    const { app, provider } = await withPayments({ paymentTtlSeconds: 1, jobsIntervalSeconds: 3600 });
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await bookingOf(app, guest, await published(app, owner));
    expect((await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token)).status).toBe(201);
    const [payment] = [...provider.payments.values()];
    expect(await deliver(app, 'payment.succeeded', { id: payment.id, status: 'succeeded', fee: 0 })).toBe(200);

    await pause(1200);
    const paid = await read(app, id, guest);
    expect(paid.status).toBe('confirmed');
    expect(paid.payment?.status).toBe('paid');
  });

  it('is refused by the configuration when its deadline or the job interval is not a whole number of seconds', async () => {
    await expect(createApplication({ databaseUrl, paymentTtlSeconds: 0 })).rejects.toThrow(
      'PAYMENT_TTL_SECONDS is a whole number of seconds, at least 1',
    );
    await expect(createApplication({ databaseUrl, jobsIntervalSeconds: 1.5 })).rejects.toThrow(
      'JOBS_INTERVAL_SECONDS is a whole number of seconds, at least 1',
    );
  });
});
