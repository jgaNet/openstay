import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';
import { event, PASSWORD, PROVIDER_KEY, SECRET, signature, StandInProvider } from '../payments/test-helpers';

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

describe("a host's statement: the money of its bookings over a range", () => {
  let folder: string;
  let databasePath: string;
  let provider: StandInProvider;
  let app: Application | undefined;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-statement-'));
    databasePath = join(folder, 'openstay.db');
    provider = new StandInProvider();
    await provider.listen();
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    await provider.close();
    rmSync(folder, { recursive: true, force: true });
  });

  async function start(): Promise<Application> {
    app = await createApplication({
      databasePath,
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

  const statementFor = (token: string | undefined, from: string, to: string) =>
    request('GET', `/hosts/me/statement?from=${from}&to=${to}`, { token });

  it('lists each charge, its fee, each refund and each payout, the oldest first, at the time the provider said it happened', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidOn(host.listing, 0, timeOn(-3, 10));
    expect((await refund(host.token, booking.id, 3000)).status).toBe(201);
    expect(
      (
        await deliver(
          event(
            'refund.succeeded',
            { id: 're_1', payment: booking.paymentId, amount: 3000, reference: booking.id, status: 'succeeded' },
            secondsOf(timeOn(-2, 9)),
          ),
        )
      ).status,
    ).toBe(200);
    await app!.runJobs();
    const payout = booking.total - FEE - 3000;
    expect(provider.payouts().map(sent => sent.body.amount)).toEqual([payout]);
    expect(
      (
        await deliver(
          event(
            'payout.paid',
            { id: 'po_1', account: 'acct_1', amount: payout, reference: booking.id, status: 'paid' },
            secondsOf(timeOn(-1, 15)),
          ),
        )
      ).status,
    ).toBe(200);

    const statement = await statementFor(host.token, dayFromToday(-4), dayFromToday(1));

    expect(statement.status).toBe(200);
    expect(statement.body).toEqual({
      lines: [
        { at: timeOn(-3, 10), type: 'charge', bookingId: booking.id, amount: booking.total },
        { at: timeOn(-3, 10), type: 'fee', bookingId: booking.id, amount: -FEE },
        { at: timeOn(-2, 9), type: 'refund', bookingId: booking.id, amount: -3000 },
        { at: timeOn(-1, 15), type: 'payout', bookingId: booking.id, amount: -payout },
      ],
      balance: 0,
    });
  });

  it('lists nothing that is still pending or that failed', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    // A payment the provider has not confirmed.
    const unpaid = await bookingOn(host.listing, 5);
    expect((await request('POST', `/bookings/${unpaid.id}/pay`, { token: unpaid.guest.token })).status).toBe(201);
    // A paid booking whose refund is still pending.
    const pending = await paidOn(host.listing, 0, timeOn(-2, 10));
    expect((await refund(host.token, pending.id, 1000)).status).toBe(201);
    // A paid booking whose refund the provider said failed: it is asked again, and is not listed either.
    const failed = await paidOn(host.listing, 10, timeOn(-2, 11));
    expect((await refund(host.token, failed.id, 500)).status).toBe(201);
    expect(
      (
        await deliver(
          event(
            'refund.failed',
            { id: 're_2', payment: failed.paymentId, amount: 500, reference: failed.id, status: 'failed' },
            secondsOf(timeOn(-1, 8)),
          ),
        )
      ).status,
    ).toBe(200);
    await app!.runJobs();

    const statement = await statementFor(host.token, dayFromToday(-3), dayFromToday(1));

    expect(statement.body.lines.map((line: { type: string }) => line.type)).toEqual(['charge', 'fee', 'charge', 'fee']);
    expect(statement.body.lines.map((line: { bookingId: string }) => line.bookingId)).toEqual([
      pending.id,
      pending.id,
      failed.id,
      failed.id,
    ]);
    expect(statement.body.balance).toBe(pending.total - FEE + failed.total - FEE);
  });

  it('lists the movements of a range from its first day up to the day before its last, and balances every movement before its end', async () => {
    await start();
    const host = await hostWithListing();
    const before = await paidOn(host.listing, 10, timeOn(-3, 12));
    const first = await paidOn(host.listing, 20, timeOn(-2, 0));
    const middle = await paidOn(host.listing, 30, timeOn(-1, 12));
    // Paid on the day the range ends: the day after the last is not in it.
    await paidOn(host.listing, 40, timeOn(0, 0));

    const statement = await statementFor(host.token, dayFromToday(-2), dayFromToday(0));

    expect(statement.status).toBe(200);
    expect(statement.body).toEqual({
      lines: [
        { at: timeOn(-2, 0), type: 'charge', bookingId: first.id, amount: first.total },
        { at: timeOn(-2, 0), type: 'fee', bookingId: first.id, amount: -FEE },
        { at: timeOn(-1, 12), type: 'charge', bookingId: middle.id, amount: middle.total },
        { at: timeOn(-1, 12), type: 'fee', bookingId: middle.id, amount: -FEE },
      ],
      // Everything paid before the end of the range counts, the lines before its start included; the last day's does not.
      balance: before.total - FEE + first.total - FEE + middle.total - FEE,
    });
  });

  it('lists only the bookings of the listings the host hosts', async () => {
    await start();
    const host = await hostWithListing();
    const other = await hostWithListing();
    const mine = await paidOn(host.listing, 0, timeOn(-1, 10));
    const theirs = await paidOn(other.listing, 0, timeOn(-1, 11));

    const statement = await statementFor(host.token, dayFromToday(-2), dayFromToday(1));
    const otherStatement = await statementFor(other.token, dayFromToday(-2), dayFromToday(1));

    expect(statement.body.lines.map((line: { bookingId: string }) => line.bookingId)).toEqual([mine.id, mine.id]);
    expect(statement.body.balance).toBe(mine.total - FEE);
    expect(otherStatement.body.lines.map((line: { bookingId: string }) => line.bookingId)).toEqual([
      theirs.id,
      theirs.id,
    ]);
  });

  it('keeps the time of a refund reported before the provider answered its request', async () => {
    await start();
    const host = await hostWithListing();
    const booking = await paidOn(host.listing, 0, timeOn(-3, 10));
    // The provider acts on the refund but its answer is lost: the refund stays requested, and the webhook reports it first.
    provider.loseNextAnswer = true;
    expect((await refund(host.token, booking.id, 3000)).status).toBe(201);
    expect(
      (
        await deliver(
          event(
            'refund.succeeded',
            { id: 're_1', payment: booking.paymentId, amount: 3000, reference: booking.id, status: 'succeeded' },
            secondsOf(timeOn(-2, 9)),
          ),
        )
      ).status,
    ).toBe(200);
    await app!.runJobs();

    const statement = await statementFor(host.token, dayFromToday(-4), dayFromToday(1));

    expect(statement.body.lines).toEqual([
      { at: timeOn(-3, 10), type: 'charge', bookingId: booking.id, amount: booking.total },
      { at: timeOn(-3, 10), type: 'fee', bookingId: booking.id, amount: -FEE },
      { at: timeOn(-2, 9), type: 'refund', bookingId: booking.id, amount: -3000 },
    ]);
  });

  it('refuses a traveller with 403, a signed-out caller with 401, and a range that is not one with 400', async () => {
    await start();
    const host = await hostWithListing();
    const guest = await accountWith(['traveller']);
    expect((await statementFor(guest.token, dayFromToday(-1), dayFromToday(1))).status).toBe(403);
    expect((await statementFor(undefined, dayFromToday(-1), dayFromToday(1))).status).toBe(401);
    expect((await request('GET', `/hosts/me/statement?to=${dayFromToday(1)}`, { token: host.token })).status).toBe(400);
    expect((await statementFor(host.token, dayFromToday(1), dayFromToday(1))).status).toBe(400);
  });
});
