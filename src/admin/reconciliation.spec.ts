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
/** The ISO time of `hour` o'clock UTC on the day `days` from today. */
const timeOn = (days: number, hour: number): string =>
  `${dayFromToday(days)}T${String(hour).padStart(2, '0')}:00:00.000Z`;
/** An ISO time as the provider gives it in an event: unix seconds. */
const secondsOf = (iso: string): number => Math.floor(Date.parse(iso) / 1000);

/** The day every movement in these tests happens on, unless a test says otherwise. */
const DAY = dayFromToday(-2);

/** A transaction as the provider lists it, for a day. */
const transaction = (type: string, amount: number, reference: string) => ({
  id: `txn_${randomUUID()}`,
  type,
  amount,
  reference,
  object: `obj_${randomUUID()}`,
  at: timeOn(-2, 12),
});

describe('reconciliation: a day of money as the provider says it moved, against what OpenStay saw', () => {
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

  async function start(options: { adminEmails?: string; withProvider?: boolean } = {}): Promise<Application> {
    app = await createApplication({
      databaseUrl: testDatabase.url,
      notifyUrl: '',
      paymentProviderUrl: options.withProvider === false ? '' : provider.url,
      paymentProviderKey: PROVIDER_KEY,
      paymentWebhookSecret: SECRET,
      adminEmails: options.adminEmails ?? '',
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

  async function accountWith(
    roles: string[],
    email = `account-${randomUUID()}@example.com`,
  ): Promise<{ id: string; email: string; token: string }> {
    const created = await request('POST', '/accounts', { body: { email, password: PASSWORD, roles } });
    expect(created.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: PASSWORD } });
    return { id: created.body.id as string, email, token: signedIn.body.token as string };
  }

  /** Starts the server with an administrator, and signs that administrator in. */
  async function startWithAdmin(): Promise<{ id: string; email: string; token: string }> {
    const email = `ops-${randomUUID()}@example.com`;
    await start({ adminEmails: email });
    return accountWith(['traveller'], email);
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

  /** A booking the traveller pays, which the provider says succeeded at `paidAt` with `fee` cents of fee. */
  async function paidOn(listing: string, startsIn: number, paidAt: string, fee = FEE) {
    const booking = await bookingOn(listing, startsIn);
    const paid = await request('POST', `/bookings/${booking.id}/pay`, { token: booking.guest.token });
    expect(paid.status).toBe(201);
    const succeeded = event(
      'payment.succeeded',
      { id: paid.body.paymentId, amount: booking.total, reference: booking.id, status: 'succeeded', fee },
      secondsOf(paidAt),
    );
    expect((await deliver(succeeded)).status).toBe(200);
    return { ...booking, paymentId: paid.body.paymentId as string };
  }

  /** The host refunds `amount` cents of a paid booking. */
  const refund = (token: string, id: string, amount: number) =>
    request('POST', `/bookings/${id}/refunds`, { token, body: { amount, reason: 'Broken shower' } });

  /** The provider says a refund OpenStay asked for succeeded at `settledAt`. */
  async function refundSucceeded(
    providerId: string,
    booking: { paymentId: string; id: string },
    amount: number,
    settledAt: string,
  ) {
    const body = event(
      'refund.succeeded',
      { id: providerId, payment: booking.paymentId, amount, reference: booking.id, status: 'succeeded' },
      secondsOf(settledAt),
    );
    expect((await deliver(body)).status).toBe(200);
  }

  /** Asks for the reconciliation with `query`, the whole query string after the `?`: a day by default. */
  const reconcile = (token: string | undefined, query = `date=${DAY}`) =>
    request('GET', `/admin/reconciliation?${query}`, { token });

  /** Sets what the provider lists for `day`. */
  const providerLists = (rows: unknown[], day: string = DAY) => provider.transactionsByDate.set(day, rows);

  it('answers 401 to a caller who is not signed in, and 403 to a signed-in account that is not an administrator', async () => {
    const admin = await startWithAdmin();
    const host = await accountWith(['host']);
    const traveller = await accountWith(['traveller']);

    expect((await reconcile(undefined)).status).toBe(401);
    expect((await reconcile(host.token)).status).toBe(403);
    expect((await reconcile(traveller.token)).status).toBe(403);
    expect(provider.transactionRequests()).toHaveLength(0);

    const granted = await reconcile(admin.token);
    expect(granted.status).toBe(200);
    expect(granted.body).toEqual({ date: DAY, matched: 0, mismatches: [] });
  });

  it('refuses everyone when no administrators are configured', async () => {
    await start({ adminEmails: '' });
    const account = await accountWith(['traveller']);
    expect((await reconcile(account.token)).status).toBe(403);
  });

  it('takes the administrators from ADMIN_EMAILS: a comma-separated list, in any case, with blanks ignored', async () => {
    const email = `ops-${randomUUID()}@example.com`;
    await start({ adminEmails: `  someone-else@example.org, ${email.toUpperCase()} ,` });
    const admin = await accountWith(['traveller'], email);
    expect((await reconcile(admin.token)).status).toBe(200);
  });

  it('refuses to start when an entry in ADMIN_EMAILS is not an email address', async () => {
    await expect(
      createApplication({
        databaseUrl: testDatabase.url,
        notifyUrl: '',
        paymentProviderUrl: provider.url,
        paymentProviderKey: PROVIDER_KEY,
        adminEmails: 'ops@example.org, not-an-email',
      }),
    ).rejects.toThrow('ADMIN_EMAILS');
  });

  it('asks the provider for the transactions of the day asked for, and answers 400 for a date that is not one', async () => {
    const admin = await startWithAdmin();

    expect((await reconcile(admin.token, '')).status).toBe(400);
    expect((await reconcile(admin.token, 'date=2026-02-30')).status).toBe(400);
    expect((await reconcile(admin.token, 'date=yesterday')).status).toBe(400);
    expect(provider.transactionRequests()).toHaveLength(0);

    expect((await reconcile(admin.token)).status).toBe(200);
    expect(provider.transactionRequests().map(sent => sent.path)).toEqual([`/transactions?date=${DAY}`]);
    expect(provider.transactionRequests()[0].authorization).toBe(`Bearer ${PROVIDER_KEY}`);
  });

  it('matches every movement that agrees: a charge, its fee, a refund and a payout, each by its type and reference', async () => {
    const admin = await startWithAdmin();
    const host = await hostWithListing();
    const opened = await request('POST', '/hosts/me/payout-account', { token: host.token });
    expect([200, 201]).toContain(opened.status);
    expect((await deliver(event('account.updated', { id: opened.body.id, status: 'enabled' }))).status).toBe(200);

    const booking = await paidOn(host.listing, 0, timeOn(-2, 10));
    expect((await refund(host.token, booking.id, 3000)).status).toBe(201);
    await refundSucceeded('re_1', booking, 3000, timeOn(-2, 11));
    await app!.runJobs();
    const payout = booking.total - FEE - 3000;
    expect(
      (
        await deliver(
          event(
            'payout.paid',
            { id: 'po_1', account: opened.body.id, amount: payout, reference: booking.id, status: 'paid' },
            secondsOf(timeOn(-2, 15)),
          ),
        )
      ).status,
    ).toBe(200);

    providerLists([
      transaction('charge', booking.total, booking.id),
      transaction('fee', -FEE, booking.id),
      transaction('refund', -3000, booking.id),
      transaction('payout', -payout, booking.id),
    ]);

    const result = await reconcile(admin.token);
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ date: DAY, matched: 4, mismatches: [] });
  });

  it('matches a weekly payout of several bookings by the reference the provider was given, the payout’s own id', async () => {
    const admin = await startWithAdmin();
    const host = await hostWithListing();
    const opened = await request('POST', '/hosts/me/payout-account', { token: host.token });
    expect((await deliver(event('account.updated', { id: opened.body.id, status: 'enabled' }))).status).toBe(200);
    const first = await paidOn(host.listing, 0, timeOn(-2, 10));
    const second = await paidOn(await listingIn(host.token), 0, timeOn(-2, 11));
    // The host is paid weekly on today's weekday, so the round that pays them is today's.
    const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
      new Date().getUTCDay()
    ];
    const schedule = await request('PUT', '/hosts/me/payout-schedule', {
      token: host.token,
      body: { schedule: 'weekly', weekday },
    });
    expect(schedule.status).toBe(200);
    await app!.runJobs();
    const [sent] = provider.payouts();
    const payout = first.total - FEE + (second.total - FEE);
    expect(
      (
        await deliver(
          event(
            'payout.paid',
            { id: 'po_1', account: opened.body.id, amount: payout, reference: sent.body.reference, status: 'paid' },
            secondsOf(timeOn(-2, 15)),
          ),
        )
      ).status,
    ).toBe(200);

    providerLists([
      transaction('charge', first.total, first.id),
      transaction('fee', -FEE, first.id),
      transaction('charge', second.total, second.id),
      transaction('fee', -FEE, second.id),
      transaction('payout', -payout, sent.body.reference as string),
    ]);

    const result = await reconcile(admin.token);
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ date: DAY, matched: 5, mismatches: [] });
  });

  it('matches a dispute lost on the day it closed, as the provider lists it, and no dispute that was won', async () => {
    const admin = await startWithAdmin();
    const host = await hostWithListing();
    const lost = await paidOn(host.listing, 0, timeOn(-2, 10));
    const won = await paidOn(host.listing, 10, timeOn(-2, 10));
    const closed = (payment: string, amount: number, outcome: string) =>
      event('dispute.closed', { id: `dp_${payment}`, payment, amount, outcome }, secondsOf(timeOn(-2, 12)));
    expect(
      (
        await deliver(
          event('dispute.created', { id: `dp_${lost.paymentId}`, payment: lost.paymentId, amount: lost.total }),
        )
      ).status,
    ).toBe(200);
    expect((await deliver(closed(lost.paymentId, lost.total, 'lost'))).status).toBe(200);
    expect(
      (
        await deliver(
          event('dispute.created', { id: `dp_${won.paymentId}`, payment: won.paymentId, amount: won.total }),
        )
      ).status,
    ).toBe(200);
    expect((await deliver(closed(won.paymentId, won.total, 'won'))).status).toBe(200);

    // The provider lists the two charges and their fees, and the dispute it took back for the lost one; a won dispute moves nothing.
    providerLists([
      transaction('charge', lost.total, lost.id),
      transaction('fee', -FEE, lost.id),
      transaction('charge', won.total, won.id),
      transaction('fee', -FEE, won.id),
      transaction('dispute', -lost.total, lost.id),
    ]);

    const result = await reconcile(admin.token);
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ date: DAY, matched: 5, mismatches: [] });
  });

  it('adds up the movements of a pair on each side: two refunds of a booking agree with the provider’s one refund of their sum', async () => {
    const admin = await startWithAdmin();
    const host = await hostWithListing();
    const booking = await paidOn(host.listing, 0, timeOn(-2, 10));
    expect((await refund(host.token, booking.id, 1000)).status).toBe(201);
    expect((await refund(host.token, booking.id, 2000)).status).toBe(201);
    await refundSucceeded('re_1', booking, 1000, timeOn(-2, 11));
    await refundSucceeded('re_2', booking, 2000, timeOn(-2, 12));

    providerLists([
      transaction('charge', booking.total, booking.id),
      transaction('fee', -FEE, booking.id),
      transaction('refund', -3000, booking.id),
    ]);

    const result = await reconcile(admin.token);
    expect(result.body).toEqual({ date: DAY, matched: 3, mismatches: [] });
  });

  it('lists every mismatch with its type, its reference, and both amounts, null on the side that has none', async () => {
    const admin = await startWithAdmin();
    const host = await hostWithListing();
    // OpenStay saw this charge and fee; the provider does not list the fee.
    const onlyOpenStay = await paidOn(host.listing, 0, timeOn(-2, 9));
    // OpenStay saw this charge and fee; the provider lists the charge for a different amount, and the fee.
    const differs = await paidOn(host.listing, 10, timeOn(-2, 10));
    const unknownRef = randomUUID();
    const disputed = randomUUID();

    providerLists([
      transaction('charge', differs.total - 100, differs.id),
      transaction('fee', -FEE, differs.id),
      transaction('charge', 5000, unknownRef),
      transaction('dispute', -2000, disputed),
    ]);

    const result = await reconcile(admin.token);

    expect(result.status).toBe(200);
    expect(result.body.matched).toBe(1);
    expect(result.body.mismatches).toHaveLength(5);
    expect(result.body.mismatches).toEqual(
      expect.arrayContaining([
        { type: 'charge', reference: onlyOpenStay.id, provider: null, openstay: onlyOpenStay.total },
        { type: 'fee', reference: onlyOpenStay.id, provider: null, openstay: -FEE },
        { type: 'charge', reference: differs.id, provider: differs.total - 100, openstay: differs.total },
        { type: 'charge', reference: unknownRef, provider: 5000, openstay: null },
        { type: 'dispute', reference: disputed, provider: -2000, openstay: null },
      ]),
    );
  });

  it('lists the mismatches by type in the order of the transaction types, then by reference', async () => {
    const admin = await startWithAdmin();
    providerLists([
      transaction('dispute', -1, 'ref-a'),
      transaction('payout', -1, 'ref-b'),
      transaction('refund', -1, 'ref-c'),
      transaction('fee', -1, 'ref-d'),
      transaction('charge', 1, 'ref-e'),
    ]);

    const result = await reconcile(admin.token);
    expect(result.body.mismatches.map((mismatch: { type: string }) => mismatch.type)).toEqual([
      'charge',
      'fee',
      'refund',
      'payout',
      'dispute',
    ]);
  });

  it('compares only the movements of the day asked for, the day running from its first second to its last', async () => {
    const admin = await startWithAdmin();
    const host = await hostWithListing();
    // Paid the day before, and the day after: neither is the day asked for, so neither is compared.
    await paidOn(host.listing, 0, timeOn(-3, 23));
    const first = await paidOn(host.listing, 10, timeOn(-2, 0));
    const last = await paidOn(host.listing, 20, timeOn(-2, 23));
    await paidOn(host.listing, 30, timeOn(-1, 0));
    providerLists([
      transaction('charge', first.total, first.id),
      transaction('fee', -FEE, first.id),
      transaction('charge', last.total, last.id),
      transaction('fee', -FEE, last.id),
    ]);

    const result = await reconcile(admin.token);

    expect(result.body).toEqual({ date: DAY, matched: 4, mismatches: [] });
  });

  it('does not compare a movement of no money: a zero fee or a zero transaction is neither listed nor matched', async () => {
    const admin = await startWithAdmin();
    const host = await hostWithListing();
    const free = await paidOn(host.listing, 0, timeOn(-2, 10), 0);
    providerLists([
      transaction('charge', free.total, free.id),
      transaction('fee', 0, free.id),
      transaction('refund', 0, randomUUID()),
    ]);

    const result = await reconcile(admin.token);

    expect(result.body).toEqual({ date: DAY, matched: 1, mismatches: [] });
  });

  it('does not count what OpenStay has not seen move: a pending payment, and a refund that is pending or failed', async () => {
    const admin = await startWithAdmin();
    const host = await hostWithListing();
    const unpaid = await bookingOn(host.listing, 0);
    expect((await request('POST', `/bookings/${unpaid.id}/pay`, { token: unpaid.guest.token })).status).toBe(201);
    const pending = await paidOn(host.listing, 10, timeOn(-2, 10));
    expect((await refund(host.token, pending.id, 1000)).status).toBe(201);
    const failed = await paidOn(host.listing, 20, timeOn(-2, 11));
    expect((await refund(host.token, failed.id, 500)).status).toBe(201);
    expect(
      (
        await deliver(
          event(
            'refund.failed',
            { id: 're_2', payment: failed.paymentId, amount: 500, reference: failed.id, status: 'failed' },
            secondsOf(timeOn(-2, 12)),
          ),
        )
      ).status,
    ).toBe(200);
    // The provider lists the two charges and their fees. It lists no refund: none has succeeded. OpenStay's pending and failed
    // refunds count for nothing, so they are not mismatches either.
    providerLists([
      transaction('charge', pending.total, pending.id),
      transaction('fee', -FEE, pending.id),
      transaction('charge', failed.total, failed.id),
      transaction('fee', -FEE, failed.id),
    ]);

    const result = await reconcile(admin.token);

    expect(result.body).toEqual({ date: DAY, matched: 4, mismatches: [] });
  });

  it('answers 502 when the provider does not answer, or lists a transaction the application cannot read', async () => {
    const admin = await startWithAdmin();

    provider.failWith = 500;
    expect((await reconcile(admin.token)).status).toBe(502);
    provider.failWith = undefined;

    providerLists([{ id: 'txn_bad', type: 'bonus', amount: 1, reference: 'ref' }]);
    expect((await reconcile(admin.token)).status).toBe(502);
  });

  it('answers 503 when the server has no payment provider', async () => {
    const email = `ops-${randomUUID()}@example.com`;
    await start({ adminEmails: email, withProvider: false });
    const admin = await accountWith(['traveller'], email);
    expect((await reconcile(admin.token)).status).toBe(503);
  });
});
