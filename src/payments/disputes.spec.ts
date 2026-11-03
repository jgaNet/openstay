import { randomUUID } from 'node:crypto';
import { Application, createApplication } from '../app';
import { event, nowSeconds, PASSWORD, PROVIDER_KEY, SECRET, signature, StandInProvider } from './test-helpers';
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
const daysFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

describe('a payment the bank disputes: its payout is held, and the outcome is kept', () => {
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

  async function listingIn(token: string): Promise<string> {
    const created = await request('POST', '/listings', {
      token,
      body: { ...DESCRIPTION, cancellationPolicy: 'flexible' },
    });
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  async function hostWithListing() {
    const host = await accountWith(['host']);
    return { ...host, listing: await listingIn(host.token) };
  }

  /** Opens the host's payout account and has the provider enable it. */
  async function enable(host: { token: string }): Promise<void> {
    const opened = await request('POST', '/hosts/me/payout-account', { token: host.token });
    expect([200, 201]).toContain(opened.status);
    const id = opened.body.id as string;
    expect((await deliver(event('account.updated', { id, status: 'enabled' }))).status).toBe(200);
  }

  /** A confirmed booking of `listing` for 3 nights for 2 guests, starting `startsIn` days from today, paid through the provider. */
  async function paidBookingOn(listing: string, startsIn: number) {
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
    const paid = await request('POST', `/bookings/${id}/pay`, { token: guest.token });
    expect(paid.status).toBe(201);
    const succeeded = event('payment.succeeded', {
      id: paid.body.paymentId,
      amount: total,
      reference: id,
      status: 'succeeded',
      fee: FEE,
    });
    expect((await deliver(succeeded)).status).toBe(200);
    return { guest, id, total, paymentId: paid.body.paymentId as string };
  }

  const readBooking = (token: string, id: string) => request('GET', `/bookings/${id}`, { token });
  const paymentOf = async (token: string, id: string) => (await readBooking(token, id)).body.payment;
  const payoutsOf = (token: string) => request('GET', '/hosts/me/payouts', { token });
  const statementOf = (token: string) =>
    request('GET', `/hosts/me/statement?from=${daysFromToday(-5)}&to=${daysFromToday(1)}`, { token });

  const disputeCreated = (id: string, payment: string, amount: number) =>
    event('dispute.created', { id, payment, amount });
  const disputeClosed = (id: string, payment: string, amount: number, outcome: string, created?: number) =>
    event('dispute.closed', { id, payment, amount, outcome }, created);
  const payoutPaid = (id: string, reference: string, amount: number) =>
    event('payout.paid', { id, account: 'acct_1', amount, reference, status: 'paid' });

  it('reads the payment disputed while the dispute is open, and holds its payout: none is sent', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);

    expect((await deliver(disputeCreated('dp_1', booking.paymentId, booking.total))).status).toBe(200);
    expect(await paymentOf(booking.guest.token, booking.id)).toMatchObject({
      status: 'paid',
      disputed: true,
    });
    expect(await paymentOf(booking.guest.token, booking.id)).not.toHaveProperty('dispute');

    await app!.runJobs();

    expect(provider.payouts()).toHaveLength(0);
    expect((await payoutsOf(host.token)).body).toEqual([]);
  });

  it('pays the host what the booking earned once the dispute is won, and reads the payment won', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    await deliver(disputeCreated('dp_1', booking.paymentId, booking.total));
    await app!.runJobs();
    expect(provider.payouts()).toHaveLength(0);

    expect((await deliver(disputeClosed('dp_1', booking.paymentId, booking.total, 'won'))).status).toBe(200);

    expect(await paymentOf(booking.guest.token, booking.id)).toMatchObject({
      status: 'paid',
      disputed: false,
      dispute: { outcome: 'won' },
    });
    await app!.runJobs();
    expect(provider.payouts().map(sent => sent.body.amount)).toEqual([booking.total - FEE]);
    const listed = await payoutsOf(host.token);
    expect(listed.body).toEqual([expect.objectContaining({ bookingIds: [booking.id], status: 'pending' })]);
  });

  it('pays the host nothing more once the dispute is lost, and the statement takes the disputed amount back', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    await deliver(disputeCreated('dp_1', booking.paymentId, booking.total));

    expect((await deliver(disputeClosed('dp_1', booking.paymentId, booking.total, 'lost'))).status).toBe(200);

    expect(await paymentOf(booking.guest.token, booking.id)).toMatchObject({
      status: 'paid',
      disputed: false,
      dispute: { outcome: 'lost' },
    });
    await app!.runJobs();
    expect(provider.payouts()).toHaveLength(0);
    expect((await payoutsOf(host.token)).body).toEqual([]);

    const statement = await statementOf(host.token);
    expect(statement.status).toBe(200);
    expect(statement.body.lines).toEqual([
      { at: expect.any(String), type: 'charge', bookingId: booking.id, amount: booking.total },
      { at: expect.any(String), type: 'fee', bookingId: booking.id, amount: -FEE },
      { at: expect.any(String), type: 'dispute', bookingId: booking.id, amount: -booking.total },
    ]);
    expect(statement.body.balance).toBe(booking.total - FEE - booking.total);
  });

  it('changes no payout of a booking already paid out, and a lost dispute still shows on the statement', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    await app!.runJobs();
    const [sent] = provider.payouts();
    expect(sent.body.amount).toBe(booking.total - FEE);
    expect((await deliver(payoutPaid('po_1', booking.id, booking.total - FEE))).status).toBe(200);

    await deliver(disputeCreated('dp_1', booking.paymentId, booking.total));
    expect((await paymentOf(booking.guest.token, booking.id)).disputed).toBe(true);
    await app!.runJobs();
    expect(provider.payouts()).toHaveLength(1);
    expect((await payoutsOf(host.token)).body).toEqual([expect.objectContaining({ status: 'paid' })]);

    // Closed a minute after the payout, so the statement's order does not depend on what second each event was made in.
    await deliver(disputeClosed('dp_1', booking.paymentId, booking.total, 'lost', nowSeconds() + 60));
    await app!.runJobs();

    expect(provider.payouts()).toHaveLength(1);
    expect((await payoutsOf(host.token)).body).toEqual([expect.objectContaining({ status: 'paid' })]);
    const statement = await statementOf(host.token);
    expect(statement.body.lines.map((line: { type: string }) => line.type)).toEqual([
      'charge',
      'fee',
      'payout',
      'dispute',
    ]);
    // Charged, less the fee, paid out, and then the disputed amount taken back: the host owes the total back.
    expect(statement.body.balance).toBe(-booking.total);
  });

  it('drops a payout not yet sent when its dispute is lost, and sends none for the booking after', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    // The provider's answer to the payout is lost: it stays asked for, and is sent again at the next round.
    provider.loseNextAnswer = true;
    await app!.runJobs();
    expect(provider.payouts()).toHaveLength(1);
    expect((await payoutsOf(host.token)).body).toEqual([expect.objectContaining({ status: 'pending' })]);

    await deliver(disputeCreated('dp_1', booking.paymentId, booking.total));
    await app!.runJobs();
    expect(provider.payouts()).toHaveLength(1);

    await deliver(disputeClosed('dp_1', booking.paymentId, booking.total, 'lost'));
    await app!.runJobs();

    expect(provider.payouts()).toHaveLength(1);
    expect((await payoutsOf(host.token)).body).toEqual([]);
  });

  it('keeps a dispute once: a repeat of it, or a close after it closed, changes nothing', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);

    await deliver(disputeCreated('dp_1', booking.paymentId, booking.total));
    await deliver(disputeCreated('dp_1', booking.paymentId, booking.total));
    await deliver(disputeClosed('dp_1', booking.paymentId, booking.total, 'won'));
    await deliver(disputeCreated('dp_1', booking.paymentId, booking.total));
    await deliver(disputeClosed('dp_1', booking.paymentId, booking.total, 'lost'));

    expect(await paymentOf(booking.guest.token, booking.id)).toMatchObject({
      disputed: false,
      dispute: { outcome: 'won' },
    });
    await app!.runJobs();
    expect(provider.payouts().map(sent => sent.body.amount)).toEqual([booking.total - FEE]);
  });

  it('keeps a dispute closed that the provider closes before it opens: the late opening does not reopen it', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);

    await deliver(disputeClosed('dp_1', booking.paymentId, booking.total, 'won'));
    await deliver(disputeCreated('dp_1', booking.paymentId, booking.total));

    expect(await paymentOf(booking.guest.token, booking.id)).toMatchObject({
      disputed: false,
      dispute: { outcome: 'won' },
    });
  });

  it('changes nothing for a dispute of a payment not kept here, or one with no valid data', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);

    await deliver(disputeCreated('dp_9', `pay_${randomUUID()}`, booking.total));
    await deliver(disputeCreated('dp_2', booking.paymentId, -1));
    await deliver(disputeClosed('dp_3', booking.paymentId, booking.total, 'maybe'));
    await deliver(event('dispute.created', { id: 'dp_4', payment: booking.paymentId }));

    expect(await paymentOf(booking.guest.token, booking.id)).toMatchObject({ disputed: false });
    expect(await paymentOf(booking.guest.token, booking.id)).not.toHaveProperty('dispute');
    await app!.runJobs();
    expect(provider.payouts().map(sent => sent.body.amount)).toEqual([booking.total - FEE]);
  });

  it('gives a payment that has no dispute as not disputed, and a booking with no payment too', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const guest = await accountWith(['traveller']);
    const asked = await request('POST', '/quotes', {
      token: guest.token,
      body: { listingId: host.listing, checkIn: daysFromToday(10), checkOut: daysFromToday(13), guests: 2 },
    });
    const booked = await request('POST', '/bookings', { token: guest.token, body: { quoteId: asked.body.id } });

    const total = (await readBooking(guest.token, booked.body.id)).body.total as number;
    expect(await paymentOf(guest.token, booked.body.id)).toEqual({
      status: 'due',
      amount: total,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });
  });
});
