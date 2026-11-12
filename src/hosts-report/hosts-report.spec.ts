import { createHmac } from 'node:crypto';
import { Application, createApplication } from '../app';
import { DAY_MS } from '../dates';
import { testDatabase } from '../testing/database';
import { FakeProvider, startFakeProvider } from '../payments/fake-provider';

const PASSWORD = 'correct horse';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const ADMIN = 'admin@example.com';
const PAYMENT_ENV = ['PAYMENT_PROVIDER_URL', 'PAYMENT_PROVIDER_KEY', 'PAYMENT_WEBHOOK_SECRET', 'ADMIN_EMAILS'] as const;

interface Account {
  id: string;
  token: string;
}

interface Row {
  hostId: string;
  country: string;
  currency: string;
  bookings: number;
  nights: number;
  paid: number;
  fees: number;
  reportable: boolean;
}

/** The terms of a listing a test makes: its country and currency (left out for the defaults), and its nightly price and cleaning fee. */
interface Terms {
  country?: string;
  currency?: string;
  nightlyPrice?: number;
  cleaningFee?: number;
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

/** The UTC midnight of today on the machine's clock. */
const todayMs = Math.floor(Date.now() / DAY_MS) * DAY_MS;

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
const daysFromToday = (days: number) => new Date(todayMs + days * DAY_MS).toISOString().slice(0, 10);

/**
 * Days from today to the first of January next year: 1 to 365. A stay that checks in the day before it is in this year, and one that
 * checks in on it is in the next. Both are inside the booking window of 365 days.
 */
const TO_NEW_YEAR = (() => {
  const now = new Date(todayMs);
  return Math.round((Date.UTC(now.getUTCFullYear() + 1, 0, 1) - todayMs) / DAY_MS);
})();
const THIS_YEAR = daysFromToday(TO_NEW_YEAR - 1).slice(0, 4);
const NEXT_YEAR = daysFromToday(TO_NEW_YEAR).slice(0, 4);
/** A stay checking in on the last day of this year, and one checking in on the first day of the next. */
const LAST_DAY_OF_THIS_YEAR = TO_NEW_YEAR - 1;
const FIRST_DAY_OF_NEXT_YEAR = TO_NEW_YEAR;

async function start(provider: FakeProvider): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    paymentProviderUrl: provider.url,
    paymentProviderKey: KEY,
    paymentWebhookSecret: SECRET,
    adminEmails: ADMIN,
    jobsIntervalSeconds: 60,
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
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const guestOf = (app: Application, email = 'guest@example.com') => account(app, email, ['traveller']);

/** The token of the administrator, signed in. The account is made the first time only; a later call finds it made. */
async function administrator(app: Application): Promise<string> {
  await send(app, 'POST', '/accounts', { email: ADMIN, password: PASSWORD, roles: ['traveller'] });
  const response = await send(app, 'POST', '/accounts/login', { email: ADMIN, password: PASSWORD });
  return ((await response.json()) as { token: string }).token;
}

/** A listing of the owner, published, with the terms given. Answers its id. */
async function listing(app: Application, owner: Account, terms: Terms = {}): Promise<string> {
  const created = await send(
    app,
    'POST',
    '/listings',
    {
      title: 'Harbour loft',
      city: 'Lisbon',
      capacity: 2,
      nightlyPrice: 12000,
      cleaningFee: 2500,
      cancellationPolicy: 'moderate',
      ...terms,
    },
    owner.token,
  );
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** A booking of `guest` at the listing, from `checkIn` days from today for `nights` nights. Answers its id and its total. */
async function book(
  app: Application,
  guest: Account,
  listingId: string,
  checkIn: number,
  nights = 3,
): Promise<{ id: string; total: number }> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(checkIn), checkOut: daysFromToday(checkIn + nights), guests: 2 },
    guest.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
  expect(response.status).toBe(201);
  const id = ((await response.json()) as { id: string }).id;
  const booking = (await (await send(app, 'GET', `/bookings/${id}`, undefined, guest.token)).json()) as {
    total: number;
  };
  return { id, total: booking.total };
}

/** The provider's id of the payment OpenStay asked for a booking. */
function providerPaymentOf(provider: FakeProvider, bookingId: string): string {
  const payment = [...provider.payments.values()].find(p => p.reference === bookingId);
  expect(payment).toBeDefined();
  return payment!.id;
}

/** A webhook as the provider sends it, signed now. */
async function deliver(app: Application, type: string, data: object): Promise<number> {
  const created = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, type, created, data });
  const signature = createHmac('sha256', SECRET).update(`${created}.${body}`).digest('hex');
  const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${created},v1=${signature}` },
    body,
  });
  return response.status;
}

/** Pays a booking through the provider, and the provider says the payment succeeded with `fee`. Answers the booking's id and total. */
async function paidBy(
  app: Application,
  provider: FakeProvider,
  guest: Account,
  booking: { id: string; total: number },
  fee = 0,
): Promise<{ id: string; total: number }> {
  expect((await send(app, 'POST', `/bookings/${booking.id}/pay`, undefined, guest.token)).status).toBe(201);
  const paymentId = providerPaymentOf(provider, booking.id);
  expect(await deliver(app, 'payment.succeeded', { id: paymentId, status: 'succeeded', fee })).toBe(200);
  return booking;
}

/** A stay of `listingId`, paid and succeeded. */
async function paidStay(
  app: Application,
  provider: FakeProvider,
  guest: Account,
  listingId: string,
  checkIn: number,
  { nights = 3, fee = 0 }: { nights?: number; fee?: number } = {},
): Promise<{ id: string; total: number }> {
  return paidBy(app, provider, guest, await book(app, guest, listingId, checkIn, nights), fee);
}

/** The provider says the refund of the payment of `bookingId` for `amount` succeeded, after the host asked for it. */
async function refundOf(
  app: Application,
  provider: FakeProvider,
  owner: Account,
  bookingId: string,
  amount: number,
): Promise<void> {
  const before = provider.refunds.size;
  const asked = await send(
    app,
    'POST',
    `/bookings/${bookingId}/refunds`,
    { amount, reason: 'changed plans' },
    owner.token,
  );
  expect(asked.status).toBe(201);
  // The refund goes to the provider once the background work runs, so it is awaited.
  await until(() => provider.refunds.size > before);
  const refund = [...provider.refunds.values()].at(-1)!;
  expect(await deliver(app, 'refund.succeeded', { id: refund.id, payment: refund.payment, status: 'succeeded' })).toBe(
    200,
  );
}

/** Waits until `check` holds, looking again every 25 milliseconds; fails after five seconds. */
async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('the condition did not hold in time');
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}

/** The report of a year, read by `token`. */
async function reportOf(app: Application, year: string, token: string): Promise<Row[]> {
  const response = await send(app, 'GET', `/admin/hosts-report?year=${year}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Row[];
}

/** The report of a year, read by the administrator. */
const reportFor = async (app: Application, year: string) => reportOf(app, year, await administrator(app));

/** The rows of one host. */
const rowsOfHost = (rows: Row[], hostId: string) => rows.filter(row => row.hostId === hostId);

/** Sets the rates (request 88), as the administrator. */
async function setRates(app: Application, token: string, rates: Record<string, number>) {
  const response = await send(app, 'PUT', '/admin/rates', { base: 'EUR', rates }, token);
  expect(response.status).toBe(200);
}

const LONG = 60_000;

describe('the yearly report on hosts', () => {
  it('is read by administrators only: signed out is refused (401), any other account (403), and an administrator reads it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await host(app);
    const guest = await guestOf(app);
    const token = await administrator(app);

    expect((await send(app, 'GET', `/admin/hosts-report?year=${THIS_YEAR}`)).status).toBe(401);
    expect((await send(app, 'GET', `/admin/hosts-report?year=${THIS_YEAR}`, undefined, owner.token)).status).toBe(403);
    expect((await send(app, 'GET', `/admin/hosts-report?year=${THIS_YEAR}`, undefined, guest.token)).status).toBe(403);
    expect((await send(app, 'GET', `/admin/hosts-report?year=${THIS_YEAR}`, undefined, token)).status).toBe(200);
  });

  it('refuses a year that is not four digits with 400, and reads nothing for it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const token = await administrator(app);

    for (const year of ['26', '20266', '2026a', '', '-202']) {
      expect((await send(app, 'GET', `/admin/hosts-report?year=${year}`, undefined, token)).status).toBe(400);
    }
    expect((await send(app, 'GET', '/admin/hosts-report', undefined, token)).status).toBe(400);
  });

  it('reading the report changes nothing: no entry of the audit log, and the same answer again', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await host(app);
    const guest = await guestOf(app);
    const token = await administrator(app);
    const listingId = await listing(app, owner);
    await paidStay(app, provider, guest, listingId, LAST_DAY_OF_THIS_YEAR);

    const first = await reportOf(app, THIS_YEAR, token);
    const second = await reportOf(app, THIS_YEAR, token);
    expect(second).toEqual(first);
    const entries = await send(app, 'GET', `/admin/audit?subjectId=${owner.id}`, undefined, token);
    expect(await entries.json()).toEqual([]);
  });

  it('counts a booking whose payment succeeded, cancelled ones included, and nothing unpaid, pending or declared', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await host(app);
    const guest = await guestOf(app);
    const listingId = await listing(app, owner);

    const paid = await paidStay(app, provider, guest, listingId, LAST_DAY_OF_THIS_YEAR, { fee: 100 });

    const cancelledListing = await listing(app, owner);
    const cancelled = await paidStay(app, provider, guest, cancelledListing, LAST_DAY_OF_THIS_YEAR, { fee: 50 });
    expect((await send(app, 'POST', `/bookings/${cancelled.id}/cancel`, undefined, guest.token)).status).toBe(200);

    // Booked and never paid.
    await book(app, guest, await listing(app, owner), LAST_DAY_OF_THIS_YEAR);
    // Payment started at the provider, but not succeeded.
    const pending = await book(app, guest, await listing(app, owner), LAST_DAY_OF_THIS_YEAR);
    expect((await send(app, 'POST', `/bookings/${pending.id}/pay`, undefined, guest.token)).status).toBe(201);
    // Declared paid by the host, which counts nothing.
    const declared = await book(app, guest, await listing(app, owner), LAST_DAY_OF_THIS_YEAR);
    expect((await send(app, 'POST', `/bookings/${declared.id}/declare-paid`, undefined, owner.token)).status).toBe(200);

    const rows = await reportFor(app, THIS_YEAR);
    expect(rows).toEqual([
      {
        hostId: owner.id,
        country: 'FR',
        currency: 'EUR',
        bookings: 2,
        nights: 6,
        paid: paid.total + cancelled.total,
        fees: 150,
        reportable: false,
      },
    ]);
  });

  it('counts a booking in the year its check-in falls in, whatever year its check-out falls in', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await host(app);
    const guest = await guestOf(app);
    const listingId = await listing(app, owner);

    // Checks in on the last day of this year and out in the next.
    const straddling = await paidStay(app, provider, guest, listingId, LAST_DAY_OF_THIS_YEAR, { nights: 3 });
    // Checks in on the first day of the next year.
    const next = await paidStay(app, provider, guest, await listing(app, owner), FIRST_DAY_OF_NEXT_YEAR);

    const thisYear = await reportFor(app, THIS_YEAR);
    expect(thisYear.map(row => [row.bookings, row.paid])).toEqual([[1, straddling.total]]);
    const nextYear = await reportFor(app, NEXT_YEAR);
    expect(nextYear.map(row => [row.bookings, row.paid])).toEqual([[1, next.total]]);
    expect(await reportFor(app, '1999')).toEqual([]);
  });

  it('takes the nights and the dates of a booking as they now are, after a change of dates made before it is paid', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await host(app);
    const guest = await guestOf(app);
    const listingId = await listing(app, owner);
    const booked = await book(app, guest, listingId, LAST_DAY_OF_THIS_YEAR, 3);

    // A change of dates is refused once the payment is under way, so it is made first: four nights from the first day of next year.
    const changed = await send(
      app,
      'POST',
      `/bookings/${booked.id}/change-dates`,
      { checkIn: daysFromToday(FIRST_DAY_OF_NEXT_YEAR), checkOut: daysFromToday(FIRST_DAY_OF_NEXT_YEAR + 4) },
      guest.token,
    );
    expect(changed.status).toBe(200);
    const moved = (await changed.json()) as { total: number };

    const paid = await paidBy(app, provider, guest, { id: booked.id, total: moved.total });
    expect(paid.total).toBe(moved.total);

    expect(await reportFor(app, THIS_YEAR)).toEqual([]);
    const rows = await reportFor(app, NEXT_YEAR);
    expect(rows.map(row => [row.nights, row.paid])).toEqual([[4, moved.total]]);
  });

  it('is what was paid less what was refunded, and a booking refunded in full counts nothing', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await host(app);
    const guest = await guestOf(app);
    const token = await administrator(app);

    // Refunded in part, the refund succeeded: what was left paid counts.
    const partial = await paidStay(app, provider, guest, await listing(app, owner), LAST_DAY_OF_THIS_YEAR);
    await refundOf(app, provider, owner, partial.id, 1000);
    // Refunded in full, the refund succeeded: counts nothing.
    const full = await paidStay(app, provider, guest, await listing(app, owner), LAST_DAY_OF_THIS_YEAR);
    await refundOf(app, provider, owner, full.id, full.total);
    // A refund asked but not yet succeeded: nothing is taken off yet.
    const asked = await paidStay(app, provider, guest, await listing(app, owner), LAST_DAY_OF_THIS_YEAR);
    expect(
      (await send(app, 'POST', `/bookings/${asked.id}/refunds`, { amount: 1000, reason: 'changed plans' }, owner.token))
        .status,
    ).toBe(201);

    const rows = await reportOf(app, THIS_YEAR, token);
    expect(rows).toEqual([
      {
        hostId: owner.id,
        country: 'FR',
        currency: 'EUR',
        bookings: 2,
        nights: 6,
        paid: partial.total - 1000 + asked.total,
        fees: 0,
        reportable: false,
      },
    ]);
  });

  it('gives a row for each host, country and currency, in the order of host, country and currency, the listing and booking giving them', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const first = await host(app, 'first@example.com');
    const second = await host(app, 'second@example.com');
    const guest = await guestOf(app);
    await setRates(app, await administrator(app), { GBP: 0.85, JPY: 160 });

    // No country named: France, by default (request 84).
    await paidStay(app, provider, guest, await listing(app, first), LAST_DAY_OF_THIS_YEAR);
    await paidStay(app, provider, guest, await listing(app, first, { country: 'ES' }), LAST_DAY_OF_THIS_YEAR);
    await paidStay(
      app,
      provider,
      guest,
      await listing(app, first, { country: 'ES', currency: 'GBP', nightlyPrice: 9000 }),
      LAST_DAY_OF_THIS_YEAR,
    );
    await paidStay(
      app,
      provider,
      guest,
      await listing(app, second, { country: 'JP', currency: 'JPY', nightlyPrice: 20000 }),
      LAST_DAY_OF_THIS_YEAR,
    );

    const rows = await reportFor(app, THIS_YEAR);
    const expected = [
      [first.id, 'ES', 'EUR'],
      [first.id, 'ES', 'GBP'],
      [first.id, 'FR', 'EUR'],
      [second.id, 'JP', 'JPY'],
    ].sort(
      (a, b) =>
        (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) ||
        (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) ||
        (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0),
    );
    expect(rows.map(row => [row.hostId, row.country, row.currency])).toEqual(expected);
  });

  it('has no row for a host with no booking that counts', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await host(app);
    const guest = await guestOf(app);
    await book(app, guest, await listing(app, owner), LAST_DAY_OF_THIS_YEAR);

    expect(await reportFor(app, THIS_YEAR)).toEqual([]);
  });

  it(
    'makes a host reportable with 30 bookings or more across its rows, the currency with no rate counting its bookings',
    async () => {
      const provider = await providerAt();
      const app = await start(provider);
      const token = await administrator(app);
      const busy = await host(app, 'busy@example.com');
      const quiet = await host(app, 'quiet@example.com');
      const guest = await guestOf(app);
      // Sets no rate for yen: the yen booking counts towards the 30, and nothing towards the euros.
      await setRates(app, token, { GBP: 0.85 });

      for (let i = 0; i < 29; i += 1) {
        await paidStay(
          app,
          provider,
          guest,
          await listing(app, busy, { nightlyPrice: 100, cleaningFee: 0 }),
          LAST_DAY_OF_THIS_YEAR,
          { nights: 1 },
        );
      }
      await paidStay(
        app,
        provider,
        guest,
        await listing(app, busy, { country: 'JP', currency: 'JPY', nightlyPrice: 100, cleaningFee: 0 }),
        LAST_DAY_OF_THIS_YEAR,
        { nights: 1 },
      );
      for (let i = 0; i < 29; i += 1) {
        await paidStay(
          app,
          provider,
          guest,
          await listing(app, quiet, { nightlyPrice: 100, cleaningFee: 0 }),
          LAST_DAY_OF_THIS_YEAR,
          { nights: 1 },
        );
      }

      const rows = await reportOf(app, THIS_YEAR, token);
      const busyRows = rowsOfHost(rows, busy.id);
      expect(busyRows.map(row => [row.country, row.currency, row.bookings])).toEqual([
        ['FR', 'EUR', 29],
        ['JP', 'JPY', 1],
      ]);
      // Every row of a host carries the same `reportable`: the host's 30 bookings make both reportable.
      expect(busyRows.map(row => row.reportable)).toEqual([true, true]);
      expect(rowsOfHost(rows, quiet.id).map(row => row.reportable)).toEqual([false]);
    },
    LONG,
  );

  it('makes a host reportable with 2,000 euros or more paid, and not with less', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const token = await administrator(app);
    const exact = await host(app, 'exact@example.com');
    const short = await host(app, 'short@example.com');
    const guest = await guestOf(app);

    const enough = await paidStay(
      app,
      provider,
      guest,
      await listing(app, exact, { nightlyPrice: 200000, cleaningFee: 0 }),
      LAST_DAY_OF_THIS_YEAR,
      { nights: 1 },
    );
    expect(enough.total).toBe(200000);
    const notEnough = await paidStay(
      app,
      provider,
      guest,
      await listing(app, short, { nightlyPrice: 199999, cleaningFee: 0 }),
      LAST_DAY_OF_THIS_YEAR,
      { nights: 1 },
    );
    expect(notEnough.total).toBe(199999);

    const rows = await reportOf(app, THIS_YEAR, token);
    expect(rowsOfHost(rows, exact.id).map(row => row.reportable)).toEqual([true]);
    expect(rowsOfHost(rows, short.id).map(row => row.reportable)).toEqual([false]);
  });

  it('turns yen into euros at the rate set, so a currency with no rate counts nothing until the rate is set', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const token = await administrator(app);
    const owner = await host(app);
    const guest = await guestOf(app);
    // ¥320 000 at a rate of 160 is 2,000 euros.
    const yen = await paidStay(
      app,
      provider,
      guest,
      await listing(app, owner, { country: 'JP', currency: 'JPY', nightlyPrice: 320000, cleaningFee: 0 }),
      LAST_DAY_OF_THIS_YEAR,
      { nights: 1 },
    );
    expect(yen.total).toBe(320000);

    expect((await reportOf(app, THIS_YEAR, token)).map(row => row.reportable)).toEqual([false]);
    await setRates(app, token, { JPY: 160 });
    expect((await reportOf(app, THIS_YEAR, token)).map(row => row.reportable)).toEqual([true]);
  });

  it('adds up the euros of every currency exactly: a pound at 0.85 is worth 1/0.85 euros, not a rounded figure', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const token = await administrator(app);
    const mixed = await host(app, 'mixed@example.com');
    const near = await host(app, 'near@example.com');
    const guest = await guestOf(app);
    await setRates(app, token, { GBP: 0.85 });

    // 1,000 euros, and £850 which is 1,000 euros at 0.85: together exactly 2,000 euros.
    await paidStay(
      app,
      provider,
      guest,
      await listing(app, mixed, { nightlyPrice: 100000, cleaningFee: 0 }),
      LAST_DAY_OF_THIS_YEAR,
      { nights: 1 },
    );
    await paidStay(
      app,
      provider,
      guest,
      await listing(app, mixed, { country: 'GB', currency: 'GBP', nightlyPrice: 85000, cleaningFee: 0 }),
      LAST_DAY_OF_THIS_YEAR,
      { nights: 1 },
    );
    // 1,000 euros, and £849.99, which is 999.988… euros: together less than 2,000.
    await paidStay(
      app,
      provider,
      guest,
      await listing(app, near, { nightlyPrice: 100000, cleaningFee: 0 }),
      LAST_DAY_OF_THIS_YEAR,
      { nights: 1 },
    );
    await paidStay(
      app,
      provider,
      guest,
      await listing(app, near, { country: 'GB', currency: 'GBP', nightlyPrice: 84999, cleaningFee: 0 }),
      LAST_DAY_OF_THIS_YEAR,
      { nights: 1 },
    );

    const rows = await reportOf(app, THIS_YEAR, token);
    expect(rowsOfHost(rows, mixed.id).map(row => row.reportable)).toEqual([true, true]);
    expect(rowsOfHost(rows, near.id).map(row => row.reportable)).toEqual([false, false]);
  });
});
