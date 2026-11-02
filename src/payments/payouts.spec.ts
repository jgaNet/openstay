import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';
import { event, PASSWORD, PROVIDER_KEY, SECRET, signature, StandInProvider } from './test-helpers';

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
const daysFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

describe('a host is paid what its paid bookings earned, through the provider', () => {
  let folder: string;
  let databasePath: string;
  let provider: StandInProvider;
  let app: Application | undefined;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-payouts-'));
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

  /** A published listing for `token`, with a tourist tax of 500 cents per guest and night, which a cancellation gives back. */
  async function listingIn(token: string): Promise<string> {
    const created = await request('POST', '/listings', {
      token,
      body: { ...DESCRIPTION, cancellationPolicy: 'flexible' },
    });
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    const taxed = await request('PUT', `/listings/${id}/tourist-tax`, { token, body: { perGuestPerNight: 500 } });
    expect(taxed.status).toBe(200);
    return id;
  }

  /** A host with a listing and no payout account yet. */
  async function hostWithListing() {
    const host = await accountWith(['host']);
    return { ...host, listing: await listingIn(host.token) };
  }

  /** Opens the host's payout account and has the provider enable it. Returns the provider's id for the account. */
  async function enable(host: { token: string }): Promise<string> {
    const opened = await request('POST', '/hosts/me/payout-account', { token: host.token });
    expect([200, 201]).toContain(opened.status);
    const id = opened.body.id as string;
    expect((await deliver(event('account.updated', { id, status: 'enabled' }))).status).toBe(200);
    return id;
  }

  /** A confirmed booking of `listing` for 3 nights for 2 guests, starting `startsIn` days from today. */
  async function bookingOn(listing: string, startsIn: number) {
    const guest = await accountWith(['traveller']);
    const asked = await request('POST', '/quotes', {
      token: guest.token,
      body: { listingId: listing, checkIn: daysFromToday(startsIn), checkOut: daysFromToday(startsIn + 3), guests: 2 },
    });
    expect(asked.status).toBe(201);
    const booked = await request('POST', '/bookings', { token: guest.token, body: { quoteId: asked.body.id } });
    expect(booked.status).toBe(201);
    const id = booked.body.id as string;
    const total = (await readBooking(guest.token, id)).body.total as number;
    return { guest, id, total };
  }

  /** A confirmed booking of `listing`, paid through the provider, which charges `FEE` for the payment. */
  async function paidBookingOn(listing: string, startsIn: number) {
    const booking = await bookingOn(listing, startsIn);
    const paid = await request('POST', `/bookings/${booking.id}/pay`, { token: booking.guest.token });
    expect(paid.status).toBe(201);
    const succeeded = event('payment.succeeded', {
      id: paid.body.paymentId,
      amount: booking.total,
      reference: booking.id,
      status: 'succeeded',
      fee: FEE,
    });
    expect((await deliver(succeeded)).status).toBe(200);
    return { ...booking, paymentId: paid.body.paymentId as string };
  }

  const readBooking = (token: string, id: string) => request('GET', `/bookings/${id}`, { token });
  const cancel = (token: string, id: string) => request('POST', `/bookings/${id}/cancel`, { token });
  const refund = (token: string, id: string, body: unknown) =>
    request('POST', `/bookings/${id}/refunds`, { token, body });
  const payoutsOf = (token: string) => request('GET', '/hosts/me/payouts', { token });
  const payoutEvent = (type: 'payout.paid' | 'payout.failed', id: string, reference: string, amount: number) =>
    event(type, { id, account: 'acct_1', amount, reference, status: type === 'payout.paid' ? 'paid' : 'failed' });

  it('pays a host the booking’s total less the fee, once its check-in has begun, and lists it as pending', async () => {
    await start();
    const host = await hostWithListing();
    const account = await enable(host);
    const booking = await paidBookingOn(host.listing, 0);

    await app!.runJobs();

    expect(provider.payouts()).toHaveLength(1);
    const [sent] = provider.payouts();
    expect(sent.body).toEqual({ account, amount: booking.total - FEE, reference: booking.id });
    expect(sent.idempotencyKey).toMatch(/^payout:/);
    const listed = await payoutsOf(host.token);
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual([
      {
        id: expect.any(String),
        bookingIds: [booking.id],
        amount: booking.total - FEE,
        status: 'pending',
        at: expect.any(String),
      },
    ]);
  });

  it('pays nothing before the check-in date begins', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    await paidBookingOn(host.listing, 2);

    await app!.runJobs();

    expect(provider.payouts()).toHaveLength(0);
    expect((await payoutsOf(host.token)).body).toEqual([]);
  });

  it('pays nothing for a confirmed booking that was never paid', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    await bookingOn(host.listing, 0);

    await app!.runJobs();

    expect(provider.payouts()).toHaveLength(0);
  });

  it('pays a host once their payout account is enabled, and not before', async () => {
    await start();
    const host = await hostWithListing();
    const booking = await paidBookingOn(host.listing, 0);

    await app!.runJobs();
    expect(provider.payouts()).toHaveLength(0);

    // The account is opened but not yet enabled by the provider: still nothing is paid.
    const opened = await request('POST', '/hosts/me/payout-account', { token: host.token });
    expect(opened.status).toBe(201);
    await app!.runJobs();
    expect(provider.payouts()).toHaveLength(0);

    expect((await deliver(event('account.updated', { id: opened.body.id, status: 'enabled' }))).status).toBe(200);
    await app!.runJobs();

    expect(provider.payouts().map(sent => sent.body)).toEqual([
      { account: opened.body.id, amount: booking.total - FEE, reference: booking.id },
    ]);
  });

  it('pays a booking once, however many rounds run', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    await paidBookingOn(host.listing, 0);

    await app!.runJobs();
    await app!.runJobs();
    await app!.runJobs();

    expect(provider.payouts()).toHaveLength(1);
    expect((await payoutsOf(host.token)).body).toHaveLength(1);
  });

  it('takes off what was refunded of the booking, the host’s refund included', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    expect((await refund(host.token, booking.id, { amount: 4000, reason: 'Broken shower' })).status).toBe(201);

    await app!.runJobs();

    expect(provider.payouts().map(sent => sent.body.amount)).toEqual([booking.total - FEE - 4000]);
  });

  it('pays nothing when the refunds leave nothing owed to the host', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    expect((await refund(host.token, booking.id, { amount: booking.total, reason: 'Cancelled by us' })).status).toBe(
      201,
    );

    await app!.runJobs();

    expect(provider.refunds()).toHaveLength(1);
    expect(provider.payouts()).toHaveLength(0);
  });

  it('pays a cancelled booking what its cancellation did not give back', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);

    // The check-in day is today, so a flexible cancellation gives back only the tourist tax.
    const cancelled = await cancel(booking.guest.token, booking.id);
    expect(cancelled.status).toBe(200);
    const owedBack = cancelled.body.refund.amount as number;
    expect(owedBack).toBe(3000);

    await app!.runJobs();

    expect(provider.refunds().map(sent => sent.body.amount)).toEqual([owedBack]);
    expect(provider.payouts().map(sent => sent.body.amount)).toEqual([booking.total - FEE - owedBack]);
  });

  it('sends a payout the provider refused again as a new request, and pays it', async () => {
    await start();
    const host = await hostWithListing();
    const account = await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    provider.refusedPayouts = 1;

    await app!.runJobs();
    expect(provider.payouts()).toHaveLength(1);
    expect((await payoutsOf(host.token)).body).toEqual([]);

    await app!.runJobs();

    expect(provider.payouts()).toHaveLength(2);
    expect(provider.payouts()[0].idempotencyKey).not.toBe(provider.payouts()[1].idempotencyKey);
    expect(provider.payouts()[1].body).toEqual({ account, amount: booking.total - FEE, reference: booking.id });
    expect((await payoutsOf(host.token)).body).toHaveLength(1);
  });

  it('sends a payout whose answer was lost again with the same key, and pays it once', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    await paidBookingOn(host.listing, 0);
    provider.loseNextAnswer = true;

    await app!.runJobs();
    expect(provider.payouts()).toHaveLength(1);
    // The payout is kept as requested, and reads as pending.
    expect((await payoutsOf(host.token)).body).toEqual([expect.objectContaining({ status: 'pending' })]);

    await app!.runJobs();

    const [first, second] = provider.payouts();
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect((await payoutsOf(host.token)).body).toHaveLength(1);
  });

  it('takes a payout the provider reports before its answer arrives, and does not ask again', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    provider.loseNextAnswer = true;

    await app!.runJobs();
    expect((await deliver(payoutEvent('payout.paid', 'po_1', booking.id, booking.total - FEE))).status).toBe(200);

    expect((await payoutsOf(host.token)).body).toEqual([expect.objectContaining({ status: 'paid' })]);
    await app!.runJobs();
    expect(provider.payouts()).toHaveLength(1);
  });

  it('marks a payout paid by the provider’s webhook, and keeps it paid', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    await app!.runJobs();

    expect((await deliver(payoutEvent('payout.paid', 'po_1', booking.id, booking.total - FEE))).status).toBe(200);
    expect((await payoutsOf(host.token)).body).toEqual([expect.objectContaining({ status: 'paid' })]);

    expect((await deliver(payoutEvent('payout.failed', 'po_1', booking.id, booking.total - FEE))).status).toBe(200);
    expect((await payoutsOf(host.token)).body).toEqual([expect.objectContaining({ status: 'paid' })]);
  });

  it('lists a payout that failed as failed, and pays what it carried again by a new payout at the next round', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    await app!.runJobs();

    expect((await deliver(payoutEvent('payout.failed', 'po_1', booking.id, booking.total - FEE))).status).toBe(200);
    expect((await payoutsOf(host.token)).body).toEqual([expect.objectContaining({ status: 'failed' })]);

    await app!.runJobs();

    expect(provider.payouts()).toHaveLength(2);
    expect(provider.payouts()[1].body).toEqual({
      account: expect.any(String),
      amount: booking.total - FEE,
      reference: booking.id,
    });
    expect(provider.payouts()[1].idempotencyKey).not.toBe(provider.payouts()[0].idempotencyKey);
    const listed = (await payoutsOf(host.token)).body as { status: string; bookingIds: string[] }[];
    expect(listed.map(entry => [entry.status, entry.bookingIds])).toEqual([
      ['pending', [booking.id]],
      ['failed', [booking.id]],
    ]);
  });

  it('pays a booking whose payout failed once more, and never reads two payouts paid for it', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    await app!.runJobs();
    expect((await deliver(payoutEvent('payout.failed', 'po_1', booking.id, booking.total - FEE))).status).toBe(200);
    await app!.runJobs();

    expect((await deliver(payoutEvent('payout.paid', 'po_2', booking.id, booking.total - FEE))).status).toBe(200);
    // The provider reports the failed payout's outcome again, and then the paid one again: neither changes the other.
    expect((await deliver(payoutEvent('payout.paid', 'po_1', booking.id, booking.total - FEE))).status).toBe(200);
    expect((await deliver(payoutEvent('payout.failed', 'po_2', booking.id, booking.total - FEE))).status).toBe(200);
    await app!.runJobs();

    const listed = (await payoutsOf(host.token)).body as { status: string }[];
    expect(listed.map(entry => entry.status)).toEqual(['paid', 'failed']);
    expect(provider.payouts()).toHaveLength(2);
  });

  it('pays a failed payout what it carried, not what refunds have taken since', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    await app!.runJobs();
    expect((await deliver(payoutEvent('payout.failed', 'po_1', booking.id, booking.total - FEE))).status).toBe(200);
    expect((await refund(host.token, booking.id, { amount: 4000, reason: 'Broken shower' })).status).toBe(201);

    await app!.runJobs();

    expect(provider.payouts().map(sent => sent.body.amount)).toEqual([booking.total - FEE, booking.total - FEE]);
  });

  it('holds what a failed payout carried while the host’s account is disabled, and pays it once it is enabled again', async () => {
    await start();
    const host = await hostWithListing();
    const account = await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    await app!.runJobs();
    expect((await deliver(payoutEvent('payout.failed', 'po_1', booking.id, booking.total - FEE))).status).toBe(200);
    expect((await deliver(event('account.updated', { id: account, status: 'disabled' }))).status).toBe(200);

    await app!.runJobs();
    expect(provider.payouts()).toHaveLength(1);

    expect((await deliver(event('account.updated', { id: account, status: 'enabled' }))).status).toBe(200);
    await app!.runJobs();

    expect(provider.payouts()).toHaveLength(2);
    expect(provider.payouts()[1].body).toEqual({ account, amount: booking.total - FEE, reference: booking.id });
  });

  it('does not send a payout that was not answered again while the host’s account is disabled', async () => {
    await start();
    const host = await hostWithListing();
    const account = await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    provider.loseNextAnswer = true;
    await app!.runJobs();
    expect(provider.payouts()).toHaveLength(1);
    expect((await deliver(event('account.updated', { id: account, status: 'disabled' }))).status).toBe(200);

    await app!.runJobs();
    expect(provider.payouts()).toHaveLength(1);

    expect((await deliver(event('account.updated', { id: account, status: 'enabled' }))).status).toBe(200);
    await app!.runJobs();

    const [first, second] = provider.payouts();
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(second.body).toEqual({ account, amount: booking.total - FEE, reference: booking.id });
    expect((await payoutsOf(host.token)).body).toHaveLength(1);
  });

  it('lists a host’s payouts the most recent first, and only to the host they are for', async () => {
    await start();
    const host = await hostWithListing();
    const other = await hostWithListing();
    await enable(host);
    await enable(other);
    const first = await paidBookingOn(host.listing, 0);
    await app!.runJobs();
    const second = await paidBookingOn(await listingIn(host.token), 0);
    await app!.runJobs();

    const listed = await payoutsOf(host.token);
    expect(listed.body.map((entry: { bookingIds: string[] }) => entry.bookingIds)).toEqual([[second.id], [first.id]]);
    expect((await payoutsOf(other.token)).body).toEqual([]);
  });

  it('refuses a payout list to anyone who is not a host, and to no one signed out', async () => {
    await start();
    const traveller = await accountWith(['traveller']);

    expect((await payoutsOf(traveller.token)).status).toBe(403);
    expect((await request('GET', '/hosts/me/payouts')).status).toBe(401);
  });
});
