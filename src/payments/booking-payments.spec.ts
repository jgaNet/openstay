import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';
import { event, nowSeconds, PASSWORD, PROVIDER_KEY, SECRET, signature, StandInProvider } from './test-helpers';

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
  cancellationPolicy: 'moderate',
};

const DAY_MS = 86_400_000;

/** The date `days` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
const daysFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

describe('paying a booking', () => {
  let folder: string;
  let databasePath: string;
  let provider: StandInProvider;
  let app: Application | undefined;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-pay-'));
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

  /** Starts the application on the test's database, with the stand-in provider unless `options` says otherwise. */
  async function start(options: { paymentProviderUrl?: string } = {}): Promise<Application> {
    app = await createApplication({
      databasePath,
      notifyUrl: '',
      paymentProviderUrl: provider.url,
      paymentProviderKey: PROVIDER_KEY,
      paymentWebhookSecret: SECRET,
      ...options,
    });
    await app.start(0);
    return app;
  }

  /** Stops the application as a restart would, and starts it again on the same database. */
  async function restart(options: { paymentProviderUrl?: string } = {}): Promise<Application> {
    await app?.stop();
    return start(options);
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

  /** Sends a webhook body with `header` as its Provider-Signature, or signed the way the provider signs them. */
  async function deliver(body: string, header: string = signature(body)): Promise<Reply> {
    const response = await fetch(`${app!.address}/${app!.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': header },
      body,
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  async function accountWith(roles: string[]): Promise<{ id: string; email: string; token: string }> {
    const email = `account-${randomUUID()}@example.com`;
    const created = await request('POST', '/accounts', { body: { email, password: PASSWORD, roles } });
    expect(created.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: PASSWORD } });
    return { id: created.body.id as string, email, token: signedIn.body.token as string };
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  /** Creates a listing for `token`, publishes it, and sets it to book on request if `mode` says so. */
  async function listingIn(token: string, mode: 'instant' | 'request' = 'instant'): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    if (mode === 'request') {
      expect((await request('PUT', `/listings/${id}/booking-mode`, { token, body: { mode } })).status).toBe(200);
    }
    return id;
  }

  /** Books a stay of 3 nights, 2 guests, starting 10 days from today, and returns the booking's id. */
  async function bookedStay(token: string, listingId: string, startsIn = 10): Promise<string> {
    const asked = await request('POST', '/quotes', {
      token,
      body: {
        listingId,
        checkIn: daysFromToday(startsIn),
        checkOut: daysFromToday(startsIn + 3),
        guests: 2,
      },
    });
    expect(asked.status).toBe(201);
    const booked = await request('POST', '/bookings', { token, body: { quoteId: asked.body.id } });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  /** A booking confirmed at once, by a traveller on a listing of a host. */
  async function confirmedBooking(startsIn?: number) {
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token);
    const guest = await traveller();
    const id = await bookedStay(guest.token, listing, startsIn);
    return { hostToken: hostAccount.token, listing, guest, id };
  }

  const readBooking = (token: string, id: string) => request('GET', `/bookings/${id}`, { token });
  const paymentOf = async (token: string, id: string) => (await readBooking(token, id)).body.payment;
  const pay = (token: string | undefined, id: string) => request('POST', `/bookings/${id}/pay`, { token });
  const changeDates = (token: string, id: string, startsIn: number) =>
    request('POST', `/bookings/${id}/change-dates`, {
      token,
      body: { checkIn: daysFromToday(startsIn), checkOut: daysFromToday(startsIn + 2) },
    });

  /** A webhook for a payment of the provider's id, paid with `fee` cents. */
  const succeeded = (paymentId: string, fee: number) =>
    event('payment.succeeded', { id: paymentId, amount: 38500, reference: 'booking', status: 'succeeded', fee });
  /** A webhook for a payment of the provider's id that failed. */
  const failed = (paymentId: string) =>
    event('payment.failed', { id: paymentId, amount: 38500, reference: 'booking', reason: 'card_declined' });

  it('owes a booking confirmed at once its total, due, with no fee yet', async () => {
    await start();
    const { guest, id } = await confirmedBooking();

    const read = await readBooking(guest.token, id);

    expect(read.body.payment).toEqual({
      status: 'due',
      amount: read.body.total,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });
    expect(read.body.total).toBe(38500);
    // The same booking, as the traveller's list and the listing's bookings read it.
    const listed = await request('GET', '/bookings/mine', { token: guest.token });
    expect(listed.body[0].payment).toEqual(read.body.payment);
  });

  it('owes a request nothing while it waits for its host, and its total once the host accepts it', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'request');
    const guest = await traveller();
    const id = await bookedStay(guest.token, listing);

    expect((await readBooking(guest.token, id)).body.payment).toBeNull();
    expect((await pay(guest.token, id)).status).toBe(409);

    await request('POST', `/bookings/${id}/accept`, { token: hostAccount.token });

    expect((await readBooking(guest.token, id)).body.payment).toEqual({
      status: 'due',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });
  });

  it('owes a declined request nothing', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'request');
    const guest = await traveller();
    const id = await bookedStay(guest.token, listing);
    await request('POST', `/bookings/${id}/decline`, { token: hostAccount.token });

    expect((await readBooking(guest.token, id)).body.payment).toBeNull();
  });

  it('pays through the provider: asks for the total with the booking as the reference, and gives the payment and its payUrl', async () => {
    await start();
    const { guest, id } = await confirmedBooking();

    const reply = await pay(guest.token, id);

    expect(reply.status).toBe(201);
    expect(reply.body).toEqual({
      paymentId: 'pay_1',
      payUrl: 'https://provider.test/pay/pay_1?session=pay-pay_1',
      actionUrl: null,
    });
    const [opened] = provider.payments();
    expect(opened).toEqual({
      method: 'POST',
      path: '/payments',
      authorization: `Bearer ${PROVIDER_KEY}`,
      idempotencyKey: `payment:${id}:1`,
      body: { amount: 38500, reference: id },
    });
    expect(await paymentOf(guest.token, id)).toEqual({
      status: 'pending',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });
  });

  it('keeps the booking confirmed while its payment is under way, and does not count it as paid', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    await pay(guest.token, id);

    const read = await readBooking(guest.token, id);

    expect(read.body.status).toBe('confirmed');
    expect(read.body.payment.status).toBe('pending');
  });

  it('gives the payment under way when asked to pay again, and opens no second one', async () => {
    await start();
    const { guest, id } = await confirmedBooking();

    const first = await pay(guest.token, id);
    const second = await pay(guest.token, id);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(provider.payments()).toHaveLength(1);
  });

  it('is paid when the provider says the payment succeeded, with the fee the provider gave, to the cent', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;

    expect((await deliver(succeeded(paymentId, 1234))).status).toBe(200);

    const read = await readBooking(guest.token, id);
    expect(read.body.payment).toEqual({
      status: 'paid',
      amount: 38500,
      fee: 1234,
      refunded: 0,
      verified: true,
      disputed: false,
      dueBy: expect.any(String),
    });
    expect(read.body.status).toBe('confirmed');
  });

  it('refuses to pay a booking that is paid', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;
    await deliver(succeeded(paymentId, 90));

    const again = await pay(guest.token, id);

    expect(again.status).toBe(409);
    expect(again.body.error).toBe('the booking is already paid');
    expect(provider.payments()).toHaveLength(1);
  });

  it('is due again when the provider says the payment failed, and the traveller pays with a new payment', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const first = (await pay(guest.token, id)).body;

    expect((await deliver(failed(first.paymentId))).status).toBe(200);
    expect(await paymentOf(guest.token, id)).toEqual({
      status: 'due',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });

    const second = await pay(guest.token, id);
    expect(second.status).toBe(201);
    expect(second.body.paymentId).toBe('pay_2');
    expect(provider.payments()[1].idempotencyKey).toBe(`payment:${id}:2`);
    expect(await paymentOf(guest.token, id)).toEqual({
      status: 'pending',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });
  });

  it('keeps a failed payment failed: a later success for it changes nothing', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;
    await deliver(failed(paymentId));

    await deliver(succeeded(paymentId, 90));

    expect(await paymentOf(guest.token, id)).toEqual({
      status: 'due',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });
  });

  it('keeps a paid payment paid: a failure, or a repeated success with another fee, changes nothing', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;
    await deliver(succeeded(paymentId, 1234));

    await deliver(failed(paymentId));
    await deliver(succeeded(paymentId, 9999));

    expect(await paymentOf(guest.token, id)).toEqual({
      status: 'paid',
      amount: 38500,
      fee: 1234,
      refunded: 0,
      verified: true,
      disputed: false,
      dueBy: expect.any(String),
    });
  });

  it('changes nothing for a success with no fee, or a payment the provider does not know', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;

    expect((await deliver(event('payment.succeeded', { id: paymentId }))).status).toBe(200);
    expect((await deliver(succeeded('pay_unknown', 90))).status).toBe(200);
    expect((await deliver(failed('pay_unknown'))).status).toBe(200);

    expect(await paymentOf(guest.token, id)).toEqual({
      status: 'pending',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });
  });

  it('refuses a booking whose payment is under way or paid to change its dates, and keeps the dates it had', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const before = (await readBooking(guest.token, id)).body;

    const { paymentId } = (await pay(guest.token, id)).body;
    expect((await changeDates(guest.token, id, 20)).status).toBe(409);

    await deliver(succeeded(paymentId, 90));
    expect((await changeDates(guest.token, id, 20)).status).toBe(409);

    const after = (await readBooking(guest.token, id)).body;
    expect(after.checkIn).toBe(before.checkIn);
    expect(after.total).toBe(before.total);
  });

  it('lets a booking that owes its total change its dates, and a payment that failed does not hold them', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    expect((await changeDates(guest.token, id, 20)).status).toBe(200);

    const { paymentId } = (await pay(guest.token, id)).body;
    await deliver(failed(paymentId));
    expect((await changeDates(guest.token, id, 30)).status).toBe(200);
  });

  it('lets only its traveller pay: its host is refused, and someone who cannot see the booking is not told it exists', async () => {
    await start();
    const { hostToken, guest, id } = await confirmedBooking();
    const stranger = await traveller();

    expect((await pay(hostToken, id)).status).toBe(403);
    expect((await pay(stranger.token, id)).status).toBe(404);
    expect((await pay(undefined, id)).status).toBe(401);
    expect(provider.payments()).toHaveLength(0);
    expect((await pay(guest.token, id)).status).toBe(201);
  });

  it('shows the payment to its host, and to a member of its organisation, but to no one else', async () => {
    await start();
    const { hostToken, listing, guest, id } = await confirmedBooking();
    const stranger = await traveller();
    const organisation = (await request('POST', '/organisations', { token: hostToken, body: { name: 'Lisbon Stays' } }))
      .body.id as string;
    await request('POST', `/listings/${listing}/move-to-organisation`, {
      token: hostToken,
      body: { organisationId: organisation },
    });
    const viewer = await host();
    expect(
      (
        await request('POST', `/organisations/${organisation}/members`, {
          token: hostToken,
          body: { email: viewer.email, role: 'viewer' },
        })
      ).status,
    ).toBe(201);

    const due = {
      status: 'due',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    };
    expect((await readBooking(hostToken, id)).body.payment).toEqual(due);
    expect((await readBooking(guest.token, id)).body.payment).toEqual(due);
    expect((await readBooking(viewer.token, id)).body.payment).toEqual(due);
    expect((await pay(viewer.token, id)).status).toBe(403);
    expect((await readBooking(stranger.token, id)).status).toBe(404);
  });

  it('refuses to pay a booking that is not confirmed, and a cancelled booking that never paid owes nothing', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'request');
    const guest = await traveller();
    const id = await bookedStay(guest.token, listing);

    const refused = await pay(guest.token, id);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe('the booking is requested, not confirmed');

    const instant = await confirmedBooking();
    expect((await request('POST', `/bookings/${instant.id}/cancel`, { token: instant.guest.token })).status).toBe(200);
    expect((await pay(instant.guest.token, instant.id)).status).toBe(409);
    expect((await readBooking(instant.guest.token, instant.id)).body.payment).toBeNull();
  });

  it('keeps the payment a cancelled booking had: a paid one stays paid, with its fee', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;
    await deliver(succeeded(paymentId, 300));

    await request('POST', `/bookings/${id}/cancel`, { token: guest.token });

    expect(await paymentOf(guest.token, id)).toEqual({
      status: 'paid',
      amount: 38500,
      fee: 300,
      refunded: 0,
      verified: true,
      disputed: false,
    });
  });

  it('is refused with 503 on a server with no provider, and the booking still shows its payment due', async () => {
    await start();
    const { guest, id } = await confirmedBooking();

    await restart({ paymentProviderUrl: '' });

    expect((await pay(guest.token, id)).status).toBe(503);
    expect(await paymentOf(guest.token, id)).toEqual({
      status: 'due',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });
  });

  it('keeps nothing when the provider fails, and a retry gets the payment the provider already opened', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    provider.loseNextAnswer = true;

    const failedPay = await pay(guest.token, id);
    expect(failedPay.status).toBe(502);
    expect(await paymentOf(guest.token, id)).toEqual({
      status: 'due',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });

    const retried = await pay(guest.token, id);
    expect(retried.status).toBe(201);
    expect(retried.body.paymentId).toBe('pay_1');
    // Both attempts carried the same key, so the provider opened one payment for them.
    expect(provider.payments().map(sent => sent.idempotencyKey)).toEqual([`payment:${id}:1`, `payment:${id}:1`]);
  });

  it('answers 502 while the provider is down, or answers with a payment other than the one asked for', async () => {
    await start();
    const down = await confirmedBooking();
    provider.failWith = 500;
    expect((await pay(down.guest.token, down.id)).status).toBe(502);
    expect(await paymentOf(down.guest.token, down.id)).toEqual({
      status: 'due',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });

    provider.failWith = undefined;
    const other = await confirmedBooking();
    // A payment the provider says is already paid is not the payment asked for, so nothing is kept of it.
    provider.paymentStatus = 'succeeded';
    expect((await pay(other.guest.token, other.id)).status).toBe(502);
    expect(await paymentOf(other.guest.token, other.id)).toEqual({
      status: 'due',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });
  });

  it('opens one payment for two requests at once, and both are given it', async () => {
    await start();
    const { guest, id } = await confirmedBooking();

    const [first, second] = await Promise.all([pay(guest.token, id), pay(guest.token, id)]);

    expect([first.status, second.status].sort()).toEqual([200, 201]);
    expect(second.body).toEqual(first.body);
    const rows = new DatabaseSync(databasePath);
    const count = rows.prepare('SELECT COUNT(*) AS count FROM payments WHERE booking_id = ?').get(id) as {
      count: number;
    };
    rows.close();
    expect(count.count).toBe(1);
  });

  it('keeps a payment under way across a restart, and marks it paid when the provider says so', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const opened = await pay(guest.token, id);

    await restart();
    expect(await paymentOf(guest.token, id)).toEqual({
      status: 'pending',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });
    expect((await pay(guest.token, id)).body).toEqual(opened.body);

    await deliver(succeeded(opened.body.paymentId, 77));
    expect(await paymentOf(guest.token, id)).toEqual({
      status: 'paid',
      amount: 38500,
      fee: 77,
      refunded: 0,
      verified: true,
      disputed: false,
      dueBy: expect.any(String),
    });
  });

  it('is not paid by a payment.succeeded webhook whose signature does not match, and is still due', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;
    const body = succeeded(paymentId, 90);

    expect((await deliver(body, signature(body, { secret: 'whsec_someone_else' }))).status).toBe(400);
    expect(await paymentOf(guest.token, id)).toEqual({
      status: 'pending',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });
  });

  describe('strong authentication', () => {
    const ACTION_URL = 'https://provider.test/authenticate/pay_1';

    /** A webhook for a payment of the provider's id that waits for its traveller to act, at `actionUrl`. */
    const requiresAction = (paymentId: string, actionUrl: unknown = ACTION_URL) =>
      event('payment.requires_action', { id: paymentId, amount: 38500, reference: 'booking', actionUrl });

    /** A confirmed booking whose traveller has paid, and whose payment the provider has asked them to act on. */
    async function awaitingAction() {
      const booking = await confirmedBooking();
      const { paymentId } = (await pay(booking.guest.token, booking.id)).body;
      expect((await deliver(requiresAction(paymentId))).status).toBe(200);
      return { ...booking, paymentId };
    }

    it('shows a payment the provider waits on the traveller for as requires_action, with the page they act on', async () => {
      await start();
      const { guest, id, hostToken } = await awaitingAction();

      const read = await readBooking(guest.token, id);

      expect(read.body.payment).toEqual({
        status: 'requires_action',
        amount: 38500,
        fee: 0,
        refunded: 0,
        verified: false,
        disputed: false,
        actionUrl: ACTION_URL,
        dueBy: expect.any(String),
      });
      expect(read.body.status).toBe('confirmed');
      expect((await readBooking(hostToken, id)).body.payment).toEqual(read.body.payment);
    });

    it('gives the newer action page when the provider sends another while the payment waits', async () => {
      await start();
      const { guest, id, paymentId } = await awaitingAction();

      await deliver(requiresAction(paymentId, 'https://provider.test/authenticate/pay_1/again'));

      expect((await readBooking(guest.token, id)).body.payment.actionUrl).toBe(
        'https://provider.test/authenticate/pay_1/again',
      );
    });

    it('stays requires_action while the traveller does not act, and is paid when the provider says the payment succeeded', async () => {
      await start();
      const { guest, id, paymentId } = await awaitingAction();

      expect((await readBooking(guest.token, id)).body.payment.status).toBe('requires_action');

      await deliver(succeeded(paymentId, 1234));

      expect(await paymentOf(guest.token, id)).toEqual({
        status: 'paid',
        amount: 38500,
        fee: 1234,
        refunded: 0,
        verified: true,
        disputed: false,
        dueBy: expect.any(String),
      });
    });

    it('is due again when the provider says the payment failed, and a new payment has no action to show', async () => {
      await start();
      const { guest, id, paymentId } = await awaitingAction();

      await deliver(failed(paymentId));
      expect(await paymentOf(guest.token, id)).toEqual({
        status: 'due',
        amount: 38500,
        fee: 0,
        refunded: 0,
        verified: false,
        disputed: false,
        dueBy: expect.any(String),
      });

      const second = await pay(guest.token, id);
      expect(second.status).toBe(201);
      expect(second.body).toEqual({
        paymentId: 'pay_2',
        payUrl: 'https://provider.test/pay/pay_2?session=pay-pay_2',
        actionUrl: null,
      });
    });

    it('gives the payment waiting for the traveller, with its actionUrl, when asked to pay again, and opens no second one', async () => {
      await start();
      const { guest, id, paymentId } = await awaitingAction();

      const again = await pay(guest.token, id);

      expect(again.status).toBe(200);
      expect(again.body).toEqual({
        paymentId,
        payUrl: `https://provider.test/pay/${paymentId}?session=pay-${paymentId}`,
        actionUrl: ACTION_URL,
      });
      expect(provider.payments()).toHaveLength(1);
    });

    it('refuses a booking whose payment waits on the traveller to change its dates', async () => {
      await start();
      const { guest, id } = await awaitingAction();

      expect((await changeDates(guest.token, id, 20)).status).toBe(409);
    });

    it('keeps the payment waiting on the traveller and its action page across a restart', async () => {
      await start();
      const { guest, id, paymentId } = await awaitingAction();

      await restart();

      expect(await paymentOf(guest.token, id)).toEqual({
        status: 'requires_action',
        amount: 38500,
        fee: 0,
        refunded: 0,
        verified: false,
        disputed: false,
        actionUrl: ACTION_URL,
        dueBy: expect.any(String),
      });
      expect((await pay(guest.token, id)).body.paymentId).toBe(paymentId);
    });

    it('changes nothing for a requires_action with no action address, or one that is not http or https', async () => {
      await start();
      const { guest, id, paymentId } = await awaitingAction();
      const before = await paymentOf(guest.token, id);

      await deliver(event('payment.requires_action', { id: paymentId }));
      await deliver(requiresAction(paymentId, 'javascript:alert(1)'));
      await deliver(requiresAction(paymentId, 'not a page'));
      await deliver(requiresAction(paymentId, 42));

      expect(await paymentOf(guest.token, id)).toEqual(before);
    });

    it('changes nothing for a requires_action for a payment not kept here', async () => {
      await start();
      const { guest, id } = await awaitingAction();

      await deliver(requiresAction('pay_unknown'));

      expect(await paymentOf(guest.token, id)).toEqual({
        status: 'requires_action',
        amount: 38500,
        fee: 0,
        refunded: 0,
        verified: false,
        disputed: false,
        actionUrl: ACTION_URL,
        dueBy: expect.any(String),
      });
    });

    it('keeps a payment paid or failed settled: a requires_action that arrives after it changes nothing', async () => {
      await start();
      const paid = await awaitingAction();
      await deliver(succeeded(paid.paymentId, 50));
      await deliver(requiresAction(paid.paymentId));
      expect(await paymentOf(paid.guest.token, paid.id)).toEqual({
        status: 'paid',
        amount: 38500,
        fee: 50,
        refunded: 0,
        verified: true,
        disputed: false,
        dueBy: expect.any(String),
      });

      const failedBooking = await awaitingAction();
      await deliver(failed(failedBooking.paymentId));
      await deliver(requiresAction(failedBooking.paymentId));
      expect(await paymentOf(failedBooking.guest.token, failedBooking.id)).toEqual({
        status: 'due',
        amount: 38500,
        fee: 0,
        refunded: 0,
        verified: false,
        disputed: false,
        dueBy: expect.any(String),
      });
    });
  });

  describe('webhooks, as they come', () => {
    const ACTION = 'https://provider.test/authenticate/pay_1';

    /** A webhook for a payment of the provider's id that waits on the traveller, at `actionUrl`, created at `created`. */
    const actionAt = (paymentId: string, actionUrl: string, created: number) =>
      event('payment.requires_action', { id: paymentId, amount: 38500, reference: 'booking', actionUrl }, created);

    it('is paid once when the provider delivers the same success twice', async () => {
      await start();
      const { guest, id } = await confirmedBooking();
      const { paymentId } = (await pay(guest.token, id)).body;
      const body = succeeded(paymentId, 1234);

      expect((await deliver(body)).status).toBe(200);
      expect((await deliver(body)).status).toBe(200);

      expect(await paymentOf(guest.token, id)).toEqual({
        status: 'paid',
        amount: 38500,
        fee: 1234,
        refunded: 0,
        verified: true,
        disputed: false,
        dueBy: expect.any(String),
      });
    });

    it('does not bring back an earlier action page when an event is delivered again after a later one', async () => {
      await start();
      const { guest, id } = await confirmedBooking();
      const { paymentId } = (await pay(guest.token, id)).body;
      // Both were created in the same second, so only the event's id tells the repeat of the first one apart.
      const first = actionAt(paymentId, `${ACTION}/first`, nowSeconds());
      const second = actionAt(paymentId, `${ACTION}/second`, nowSeconds());

      await deliver(first);
      await deliver(second);
      expect((await deliver(first)).status).toBe(200);

      expect((await paymentOf(guest.token, id)).actionUrl).toBe(`${ACTION}/second`);
    });

    it('does not replace a newer action page with an older one that the provider delivers late', async () => {
      await start();
      const { guest, id } = await confirmedBooking();
      const { paymentId } = (await pay(guest.token, id)).body;
      const now = nowSeconds();

      await deliver(actionAt(paymentId, `${ACTION}/newer`, now));
      expect((await deliver(actionAt(paymentId, `${ACTION}/older`, now - 120))).status).toBe(200);

      expect((await paymentOf(guest.token, id)).actionUrl).toBe(`${ACTION}/newer`);
    });

    it('answers 2xx to a refund or a payout it does not know, and changes nothing', async () => {
      await start();
      const { guest, id } = await confirmedBooking();
      const { paymentId } = (await pay(guest.token, id)).body;

      expect((await deliver(event('refund.succeeded', { id: 're_1', paymentId, amount: 38500 }))).status).toBe(200);
      expect((await deliver(event('payout.paid', { id: 'po_1', amount: 38500 }))).status).toBe(200);

      expect(await paymentOf(guest.token, id)).toEqual({
        status: 'pending',
        amount: 38500,
        fee: 0,
        refunded: 0,
        verified: false,
        disputed: false,
        dueBy: expect.any(String),
      });
    });
  });
});
