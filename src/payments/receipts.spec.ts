import { randomUUID } from 'node:crypto';
import { Application, createApplication } from '../app';
import { MIGRATIONS, openDatabase } from '../database';
import { newTestDatabase, TestDatabase, withConnection } from '../test-database';
import { event, nowSeconds, PASSWORD, PROVIDER_KEY, SECRET, signature, StandInProvider } from './test-helpers';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

interface Account {
  id: string;
  token: string;
}

const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
};

const DAY_MS = 86_400_000;
const daysFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
const isoOf = (seconds: number): string => new Date(seconds * 1000).toISOString();

const succeeded = (paymentId: string, bookingId: string, amount: number, created = nowSeconds()): string =>
  event('payment.succeeded', { id: paymentId, amount, reference: bookingId, status: 'succeeded', fee: 1234 }, created);

const refundEvent = (
  type: 'refund.succeeded' | 'refund.failed',
  id: string,
  paymentId: string,
  amount: number,
  reference: string,
  created = nowSeconds(),
): string =>
  event(
    type,
    { id, payment: paymentId, amount, reference, status: type === 'refund.succeeded' ? 'succeeded' : 'failed' },
    created,
  );

describe('receipts for the money that moves through the provider', () => {
  let testDatabase: TestDatabase;
  let provider: StandInProvider;
  let apps: Application[] = [];

  beforeEach(async () => {
    testDatabase = await newTestDatabase();
    provider = new StandInProvider();
    await provider.listen();
  });

  afterEach(async () => {
    for (const app of apps) {
      await app.stop();
    }
    apps = [];
    await provider.close();
    await testDatabase.drop();
  });

  /** Starts another server on the same database, as a second server of the application would be. */
  async function start(): Promise<Application> {
    const app = await createApplication({
      databaseUrl: testDatabase.url,
      notifyUrl: '',
      paymentProviderUrl: provider.url,
      paymentProviderKey: PROVIDER_KEY,
      paymentWebhookSecret: SECRET,
    });
    await app.start(0);
    apps.push(app);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token, via = apps[0] }: { body?: unknown; token?: string; via?: Application } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${via.address}/${via.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  /** Sends a webhook body, signed the way the provider signs them, to `via`. */
  async function deliver(body: string, via: Application = apps[0]): Promise<Reply> {
    const response = await fetch(`${via.address}/${via.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': signature(body) },
      body,
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  async function accountWith(roles: string[]): Promise<Account> {
    const email = `account-${randomUUID()}@example.com`;
    const created = await request('POST', '/accounts', { body: { email, password: PASSWORD, roles } });
    expect(created.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: PASSWORD } });
    return { id: created.body.id as string, token: signedIn.body.token as string };
  }

  async function listingIn(token: string): Promise<string> {
    const created = await request('POST', '/listings', {
      token,
      body: { ...DESCRIPTION, cancellationPolicy: 'strict' },
    });
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  /** A confirmed booking of `listing` for `guest`, for a stay of 3 nights starting `startsIn` days from today. */
  async function bookingFor(guest: Account, listing: string, startsIn: number): Promise<string> {
    const asked = await request('POST', '/quotes', {
      token: guest.token,
      body: { listingId: listing, checkIn: daysFromToday(startsIn), checkOut: daysFromToday(startsIn + 3), guests: 2 },
    });
    expect(asked.status).toBe(201);
    const booked = await request('POST', '/bookings', { token: guest.token, body: { quoteId: asked.body.id } });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  /** Opens the provider's payment of a booking, which is not yet reported as succeeded. */
  async function payment(guest: Account, id: string): Promise<{ paymentId: string; total: number }> {
    const paid = await request('POST', `/bookings/${id}/pay`, { token: guest.token });
    expect(paid.status).toBe(201);
    const total = (await request('GET', `/bookings/${id}`, { token: guest.token })).body.total as number;
    return { paymentId: paid.body.paymentId as string, total };
  }

  /** A booking paid through the provider, whose payment the provider reports succeeded at `created`. */
  async function paidBooking(guest: Account, listing: string, startsIn: number, created = nowSeconds() - 60) {
    const id = await bookingFor(guest, listing, startsIn);
    const { paymentId, total } = await payment(guest, id);
    expect((await deliver(succeeded(paymentId, id, total, created))).status).toBe(200);
    return { id, paymentId, total };
  }

  const receiptsOf = async (account: Account) =>
    (await request('GET', '/receipts/mine', { token: account.token })).body;

  it('gives a traveller a receipt for each payment that succeeds, lists them to them alone, the most recent first', async () => {
    await start();
    const host = await accountWith(['host']);
    const listing = await listingIn(host.token);
    const guest = await accountWith(['traveller']);
    const base = nowSeconds();
    const first = await paidBooking(guest, listing, 10, base - 120);
    const second = await paidBooking(guest, listing, 20, base - 60);

    expect(await receiptsOf(guest)).toEqual([
      { number: 2, kind: 'payment', bookingId: second.id, amount: second.total, at: isoOf(base - 60) },
      { number: 1, kind: 'payment', bookingId: first.id, amount: first.total, at: isoOf(base - 120) },
    ]);
    expect(await receiptsOf(host)).toEqual([]);
    expect(await receiptsOf(await accountWith(['traveller']))).toEqual([]);
    expect((await request('GET', '/receipts/mine')).status).toBe(401);
  });

  it('gives a receipt for a refund that succeeds, for its positive amount, and none while it is pending or failed', async () => {
    await start();
    const host = await accountWith(['host']);
    const listing = await listingIn(host.token);
    const guest = await accountWith(['traveller']);
    const { id, paymentId } = await paidBooking(guest, listing, 10);

    const given = await request('POST', `/bookings/${id}/refunds`, {
      token: host.token,
      body: { amount: 1000, reason: 'Broken shower' },
    });
    expect(given.status).toBe(201);
    expect(await receiptsOf(guest)).toHaveLength(1);

    // The first refund fails: no receipt, and the host's refund is asked for again.
    expect((await deliver(refundEvent('refund.failed', 're_1', paymentId, 1000, id))).status).toBe(200);
    expect(await receiptsOf(guest)).toHaveLength(1);
    await apps[0].runJobs();
    expect(provider.refunds()).toHaveLength(2);

    expect((await deliver(refundEvent('refund.succeeded', 're_2', paymentId, 1000, id))).status).toBe(200);
    expect(await receiptsOf(guest)).toEqual([
      { number: 2, kind: 'refund', bookingId: id, amount: 1000, at: expect.any(String) },
      { number: 1, kind: 'payment', bookingId: id, amount: expect.any(Number), at: expect.any(String) },
    ]);
  });

  it('gives each success one receipt, however many times the provider reports it', async () => {
    await start();
    const host = await accountWith(['host']);
    const listing = await listingIn(host.token);
    const guest = await accountWith(['traveller']);
    const { id, paymentId, total } = await paidBooking(guest, listing, 10);

    // A second event about the same payment, with an id of its own, changes nothing.
    expect((await deliver(succeeded(paymentId, id, total))).status).toBe(200);
    expect(await receiptsOf(guest)).toHaveLength(1);

    const given = await request('POST', `/bookings/${id}/refunds`, {
      token: host.token,
      body: { amount: 1000, reason: 'Late check-out' },
    });
    expect(given.status).toBe(201);
    expect((await deliver(refundEvent('refund.succeeded', 're_1', paymentId, 1000, id))).status).toBe(200);
    expect((await deliver(refundEvent('refund.succeeded', 're_1', paymentId, 1000, id))).status).toBe(200);
    expect(await receiptsOf(guest)).toEqual([
      { number: 2, kind: 'refund', bookingId: id, amount: 1000, at: expect.any(String) },
      { number: 1, kind: 'payment', bookingId: id, amount: total, at: expect.any(String) },
    ]);
  });

  it('gives one receipt to a refund the provider reports before it answers the request for it', async () => {
    await start();
    const host = await accountWith(['host']);
    const listing = await listingIn(host.token);
    const guest = await accountWith(['traveller']);
    const { id, paymentId } = await paidBooking(guest, listing, 10);

    // The webhook arrives first, so the refund is kept from it; the answer to the host's request then joins the two.
    expect((await deliver(refundEvent('refund.succeeded', 're_1', paymentId, 1000, id))).status).toBe(200);
    const given = await request('POST', `/bookings/${id}/refunds`, {
      token: host.token,
      body: { amount: 1000, reason: 'Broken shower' },
    });
    expect(given.status).toBe(201);

    expect(provider.refunds()).toHaveLength(1);
    expect((await request('GET', `/bookings/${id}/refunds`, { token: host.token })).body).toEqual([
      expect.objectContaining({ id: given.body.id, amount: 1000, status: 'refunded' }),
    ]);
    expect(
      (await receiptsOf(guest)).map((receipt: { number: number; kind: string }) => [receipt.number, receipt.kind]),
    ).toEqual([
      [2, 'refund'],
      [1, 'payment'],
    ]);
  });

  it('numbers the successes handled at the same moment from 1, with no gap and no repeat, across two servers on one database', async () => {
    const first = await start();
    const second = await start();
    const host = await accountWith(['host']);
    const listing = await listingIn(host.token);
    const guest = await accountWith(['traveller']);

    const bookings: { id: string; paymentId: string; total: number }[] = [];
    for (const startsIn of [10, 14, 18, 22, 26, 30]) {
      const id = await bookingFor(guest, listing, startsIn);
      bookings.push({ id, ...(await payment(guest, id)) });
    }
    // All six successes are delivered at once, alternately to each server.
    const replies = await Promise.all(
      bookings.map((booking, index) =>
        deliver(succeeded(booking.paymentId, booking.id, booking.total), index % 2 === 0 ? first : second),
      ),
    );
    expect(replies.map(reply => reply.status)).toEqual([200, 200, 200, 200, 200, 200]);

    const receipts: { number: number; bookingId: string }[] = await receiptsOf(guest);
    expect(receipts.map(receipt => receipt.number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new Set(receipts.map(receipt => receipt.bookingId))).toEqual(new Set(bookings.map(booking => booking.id)));
  });

  it('numbers the successes kept before receipts existed, by their times, when the database is brought up to date', async () => {
    await start();
    const host = await accountWith(['host']);
    const listing = await listingIn(host.token);
    const guest = await accountWith(['traveller']);
    const base = nowSeconds();
    const earlier = await paidBooking(guest, listing, 10, base - 300);
    const later = await paidBooking(guest, listing, 20, base - 200);
    const refunded = await request('POST', `/bookings/${later.id}/refunds`, {
      token: host.token,
      body: { amount: 1000, reason: 'Broken shower' },
    });
    expect(refunded.status).toBe(201);
    expect(
      (await deliver(refundEvent('refund.succeeded', 're_1', later.paymentId, 1000, later.id, base - 100))).status,
    ).toBe(200);

    // A database as it was before receipts: the table is gone, and so is what the migrations after it added, so that they are
    // applied again with it. Closing accounts is one of them. The payouts go back to the columns they had, and each keeps its provider's id.
    const receiptsVersion = MIGRATIONS.findIndex(migration => migration.includes('CREATE TABLE receipts'));
    await withConnection(testDatabase.url, async database => {
      await database.run('DROP TABLE receipts');
      await database.run('DROP TABLE payout_schedules');
      await database.run('ALTER TABLE payouts DROP COLUMN batch_id, ADD COLUMN provider_id TEXT UNIQUE');
      await database.run('DROP TABLE payout_batches');
      await database.run(
        'ALTER TABLE accounts DROP CONSTRAINT closed_account_keeps_no_credentials, DROP COLUMN closed_at, ALTER COLUMN email SET NOT NULL, ALTER COLUMN password_hash SET NOT NULL',
      );
      await database.run('UPDATE schema_version SET version = ? WHERE id = 1', [receiptsVersion]);
    });
    await (await openDatabase(testDatabase.url)).close();

    const kept = await withConnection(testDatabase.url, database =>
      database.all<{ number: number; kind: string; booking_id: string; amount: number; at: string }>(
        'SELECT number, kind, booking_id, amount, at FROM receipts ORDER BY number',
      ),
    );
    expect(kept).toEqual([
      { number: 1, kind: 'payment', booking_id: earlier.id, amount: earlier.total, at: isoOf(base - 300) },
      { number: 2, kind: 'payment', booking_id: later.id, amount: later.total, at: isoOf(base - 200) },
      { number: 3, kind: 'refund', booking_id: later.id, amount: 1000, at: isoOf(base - 100) },
    ]);
  });
});
