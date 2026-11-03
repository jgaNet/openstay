import { randomUUID } from 'node:crypto';
import { Application, createApplication } from '../app';
import { event, PASSWORD, PROVIDER_KEY, SECRET, signature, StandInProvider } from '../payments/test-helpers';
import { newTestDatabase, TestDatabase } from '../test-database';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
};

/** The fee the provider charges for each payment in these tests, in cents. */
const FEE = 1234;

const DAY_MS = 86_400_000;
/** The UTC day `days` from today, as `YYYY-MM-DD`. */
const dayFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
/** An ISO time as the provider gives it in an event: unix seconds. */
const secondsOf = (iso: string): number => Math.floor(Date.parse(iso) / 1000);

describe("a host's earnings by month", () => {
  let testDatabase: TestDatabase;
  let provider: StandInProvider;
  let app: Application | undefined;

  beforeEach(async () => {
    testDatabase = await newTestDatabase();
    provider = new StandInProvider();
    await provider.listen();
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    await provider.close();
    await testDatabase.drop();
  });

  async function start(): Promise<Application> {
    app = await createApplication({
      databaseUrl: testDatabase.url,
      notifyUrl: '',
      paymentProviderUrl: provider.url,
      paymentProviderKey: PROVIDER_KEY,
      paymentWebhookSecret: SECRET,
    });
    await app.start(0);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token }: { body?: unknown; token?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  /** Sends a webhook body, signed the way the provider signs them. */
  async function deliver(body: string): Promise<Reply> {
    const response = await fetch(`${app!.address}/${app!.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': signature(body) },
      body,
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  async function accountWith(roles: string[]): Promise<{ id: string; token: string }> {
    const email = `account-${randomUUID()}@example.com`;
    const created = await request('POST', '/accounts', { body: { email, password: PASSWORD, roles } });
    expect(created.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: PASSWORD } });
    return { id: created.body.id as string, token: signedIn.body.token as string };
  }

  /** A published listing for `token`. */
  async function listingIn(token: string): Promise<string> {
    const created = await request('POST', '/listings', {
      token,
      body: { ...DESCRIPTION, cancellationPolicy: 'flexible' },
    });
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  /** A host with a published listing. */
  async function hostWithListing() {
    const host = await accountWith(['host']);
    return { ...host, listing: await listingIn(host.token) };
  }

  /** Opens the host's payout account and has the provider enable it. */
  async function enable(host: { token: string }): Promise<void> {
    const opened = await request('POST', '/hosts/me/payout-account', { token: host.token });
    expect([200, 201]).toContain(opened.status);
    expect((await deliver(event('account.updated', { id: opened.body.id, status: 'enabled' }))).status).toBe(200);
  }

  /** A confirmed booking of `listing` for 3 nights for 2 guests, starting `startsIn` days from today. */
  async function bookingOn(listing: string, startsIn: number) {
    const guest = await accountWith(['traveller']);
    const asked = await request('POST', '/quotes', {
      token: guest.token,
      body: {
        listingId: listing,
        checkIn: dayFromToday(startsIn),
        checkOut: dayFromToday(startsIn + 3),
        guests: 2,
      },
    });
    expect(asked.status).toBe(201);
    const booked = await request('POST', '/bookings', { token: guest.token, body: { quoteId: asked.body.id } });
    expect(booked.status).toBe(201);
    const id = booked.body.id as string;
    const total = (await request('GET', `/bookings/${id}`, { token: guest.token })).body.total as number;
    return { guest, id, total };
  }

  /** A booking the traveller pays, which the provider says succeeded at `paidAt`, charging `FEE`. */
  async function paidOn(listing: string, startsIn: number, paidAt: string) {
    const booking = await bookingOn(listing, startsIn);
    const paid = await request('POST', `/bookings/${booking.id}/pay`, { token: booking.guest.token });
    expect(paid.status).toBe(201);
    const succeeded = event(
      'payment.succeeded',
      { id: paid.body.paymentId, amount: booking.total, reference: booking.id, status: 'succeeded', fee: FEE },
      secondsOf(paidAt),
    );
    expect((await deliver(succeeded)).status).toBe(200);
    return { ...booking, paymentId: paid.body.paymentId as string };
  }

  /** The host refunds `amount` cents of a paid booking. */
  const refund = (token: string, id: string, amount: number) =>
    request('POST', `/bookings/${id}/refunds`, { token, body: { amount, reason: 'Broken shower' } });

  const earningsFor = (token: string | undefined, query: string) =>
    request('GET', `/hosts/me/earnings?${query}`, { token });

  it('lists each month something happened in, with its charges, fees and refunds, the oldest first', async () => {
    await start();
    const host = await hostWithListing();
    const january = await paidOn(host.listing, 0, '2025-01-31T23:30:00.000Z');
    const february = await paidOn(host.listing, 10, '2025-02-01T00:00:00.000Z');
    expect((await refund(host.token, january.id, 3000)).status).toBe(201);
    expect(
      (
        await deliver(
          event(
            'refund.succeeded',
            { id: 're_1', payment: january.paymentId, amount: 3000, reference: january.id, status: 'succeeded' },
            secondsOf('2025-02-03T09:00:00.000Z'),
          ),
        )
      ).status,
    ).toBe(200);

    const earnings = await earningsFor(host.token, 'year=2025');

    expect(earnings.status).toBe(200);
    expect(earnings.body).toEqual([
      { month: '2025-01', charged: january.total, fees: FEE, refunded: 0, paidOut: 0 },
      { month: '2025-02', charged: february.total, fees: FEE, refunded: 3000, paidOut: 0 },
    ]);
  });

  it('counts a payout in the month the provider said it was paid, and each amount as a positive number', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidOn(host.listing, 0, '2025-03-10T10:00:00.000Z');
    await app!.runJobs();
    const payout = booking.total - FEE;
    expect(provider.payouts().map(sent => sent.body.amount)).toEqual([payout]);
    expect(
      (
        await deliver(
          event(
            'payout.paid',
            { id: 'po_1', account: 'acct_1', amount: payout, reference: booking.id, status: 'paid' },
            secondsOf('2025-04-05T15:00:00.000Z'),
          ),
        )
      ).status,
    ).toBe(200);

    const earnings = await earningsFor(host.token, 'year=2025');

    expect(earnings.body).toEqual([
      { month: '2025-03', charged: booking.total, fees: FEE, refunded: 0, paidOut: 0 },
      { month: '2025-04', charged: 0, fees: 0, refunded: 0, paidOut: payout },
    ]);
  });

  it('counts a lost dispute in nothing, and a month with only a dispute is not listed', async () => {
    await start();
    const host = await hostWithListing();
    const booking = await paidOn(host.listing, 0, '2025-06-01T12:00:00.000Z');
    await deliver(event('dispute.created', { id: 'dp_1', payment: booking.paymentId, amount: booking.total }));
    expect(
      (
        await deliver(
          event(
            'dispute.closed',
            { id: 'dp_1', payment: booking.paymentId, amount: booking.total, outcome: 'lost' },
            secondsOf('2025-07-02T12:00:00.000Z'),
          ),
        )
      ).status,
    ).toBe(200);

    const earnings = await earningsFor(host.token, 'year=2025');

    expect(earnings.body).toEqual([{ month: '2025-06', charged: booking.total, fees: FEE, refunded: 0, paidOut: 0 }]);
  });

  it('counts nothing declared outside OpenStay, nor a payment, refund or payout the provider has not confirmed', async () => {
    await start();
    const host = await hostWithListing();
    // Declared paid by the traveller: not a movement of money through the provider.
    const declared = await bookingOn(host.listing, 5);
    const declaredReply = await request('POST', `/bookings/${declared.id}/declare-paid`, { token: host.token });
    expect([200, 201]).toContain(declaredReply.status);
    // A payment the provider has not confirmed.
    const unpaid = await bookingOn(host.listing, 10);
    expect((await request('POST', `/bookings/${unpaid.id}/pay`, { token: unpaid.guest.token })).status).toBe(201);
    // A paid booking whose refund is still pending, and one whose refund the provider said failed.
    const paid = await paidOn(host.listing, 0, '2025-05-10T10:00:00.000Z');
    expect((await refund(host.token, paid.id, 1000)).status).toBe(201);
    const failed = await paidOn(host.listing, 20, '2025-05-11T10:00:00.000Z');
    expect((await refund(host.token, failed.id, 500)).status).toBe(201);
    expect(
      (
        await deliver(
          event(
            'refund.failed',
            { id: 're_2', payment: failed.paymentId, amount: 500, reference: failed.id, status: 'failed' },
            secondsOf('2025-05-12T08:00:00.000Z'),
          ),
        )
      ).status,
    ).toBe(200);

    const earnings = await earningsFor(host.token, 'year=2025');

    expect(earnings.body).toEqual([
      { month: '2025-05', charged: paid.total + failed.total, fees: 2 * FEE, refunded: 0, paidOut: 0 },
    ]);
  });

  it('places each movement by the year and month of the UTC time the provider gave it, and lists only that year', async () => {
    await start();
    const host = await hostWithListing();
    await paidOn(host.listing, 0, '2024-12-31T23:59:59.000Z');
    const first = await paidOn(host.listing, 10, '2025-01-01T00:00:00.000Z');
    const last = await paidOn(host.listing, 20, '2025-12-31T23:59:59.000Z');
    await paidOn(host.listing, 30, '2026-01-01T00:00:00.000Z');

    const earnings = await earningsFor(host.token, 'year=2025');

    expect(earnings.body).toEqual([
      { month: '2025-01', charged: first.total, fees: FEE, refunded: 0, paidOut: 0 },
      { month: '2025-12', charged: last.total, fees: FEE, refunded: 0, paidOut: 0 },
    ]);
  });

  it('lists only the bookings of the listings the host hosts', async () => {
    await start();
    const host = await hostWithListing();
    const other = await hostWithListing();
    const mine = await paidOn(host.listing, 0, '2025-08-01T10:00:00.000Z');
    await paidOn(other.listing, 0, '2025-08-01T11:00:00.000Z');

    const earnings = await earningsFor(host.token, 'year=2025');

    expect(earnings.body).toEqual([{ month: '2025-08', charged: mine.total, fees: FEE, refunded: 0, paidOut: 0 }]);
  });

  it('lists nothing for a year with nothing in it', async () => {
    await start();
    const host = await hostWithListing();
    await paidOn(host.listing, 0, '2025-08-01T10:00:00.000Z');

    expect((await earningsFor(host.token, 'year=2030')).body).toEqual([]);
  });

  it('refuses a traveller with 403, a signed-out caller with 401, and a year that is missing or not one with 400', async () => {
    await start();
    const host = await hostWithListing();
    const guest = await accountWith(['traveller']);
    expect((await earningsFor(guest.token, 'year=2025')).status).toBe(403);
    expect((await earningsFor(undefined, 'year=2025')).status).toBe(401);
    expect((await earningsFor(host.token, '')).status).toBe(400);
    expect((await earningsFor(host.token, 'year=25')).status).toBe(400);
    expect((await earningsFor(host.token, 'year=2025&year=2026')).status).toBe(400);
  });
});
