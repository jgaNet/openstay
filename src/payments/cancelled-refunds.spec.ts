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

const DAY_MS = 86_400_000;
const daysFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

describe('a paid booking that is cancelled is refunded through the provider', () => {
  let folder: string;
  let databasePath: string;
  let provider: StandInProvider;
  let app: Application | undefined;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-cancelled-refunds-'));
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

  /**
   * Creates and publishes a listing for `token` under `policy`. With `touristTax`, the city charges 500 cents per guest and
   * night, so a cancellation owes back the tax in full whatever the policy.
   */
  async function listingIn(token: string, policy: string, { touristTax = true } = {}): Promise<string> {
    const created = await request('POST', '/listings', {
      token,
      body: { ...DESCRIPTION, cancellationPolicy: policy },
    });
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    if (touristTax) {
      const taxed = await request('PUT', `/listings/${id}/tourist-tax`, { token, body: { perGuestPerNight: 500 } });
      expect(taxed.status).toBe(200);
    }
    return id;
  }

  /** A confirmed booking of a stay of 3 nights for 2 guests, starting `startsIn` days from today. */
  async function confirmedBooking(policy: string, startsIn: number, options: { touristTax?: boolean } = {}) {
    const hostAccount = await accountWith(['host']);
    const listing = await listingIn(hostAccount.token, policy, options);
    const guest = await accountWith(['traveller']);
    const asked = await request('POST', '/quotes', {
      token: guest.token,
      body: { listingId: listing, checkIn: daysFromToday(startsIn), checkOut: daysFromToday(startsIn + 3), guests: 2 },
    });
    expect(asked.status).toBe(201);
    const booked = await request('POST', '/bookings', { token: guest.token, body: { quoteId: asked.body.id } });
    expect(booked.status).toBe(201);
    return { hostToken: hostAccount.token, guest, id: booked.body.id as string };
  }

  const readBooking = (token: string, id: string) => request('GET', `/bookings/${id}`, { token });
  const cancel = (token: string, id: string) => request('POST', `/bookings/${id}/cancel`, { token });
  const pay = (token: string, id: string) => request('POST', `/bookings/${id}/pay`, { token });
  const succeeded = (paymentId: string, amount: number, fee = 1234) =>
    event('payment.succeeded', { id: paymentId, amount, reference: 'booking', status: 'succeeded', fee });
  const refundEvent = (
    type: 'refund.succeeded' | 'refund.failed',
    id: string,
    paymentId: string,
    amount: number,
    reference: string,
  ) =>
    event(type, {
      id,
      payment: paymentId,
      amount,
      reference,
      status: type === 'refund.succeeded' ? 'succeeded' : 'failed',
    });

  /** A confirmed booking, paid, with the provider's payment succeeded. */
  async function paidBooking(policy: string, startsIn: number, options: { touristTax?: boolean } = {}) {
    const booking = await confirmedBooking(policy, startsIn, options);
    const paid = await pay(booking.guest.token, booking.id);
    expect(paid.status).toBe(201);
    const amount = (await readBooking(booking.guest.token, booking.id)).body.total as number;
    expect((await deliver(succeeded(paid.body.paymentId, amount))).status).toBe(200);
    return { ...booking, paymentId: paid.body.paymentId as string, total: amount };
  }

  it('asks the provider to refund a traveller’s cancellation what it owes back, with the booking as the reference', async () => {
    await start();
    const { guest, id, paymentId, total } = await paidBooking('flexible', 7);

    const cancelled = await cancel(guest.token, id);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.refund).toEqual({ amount: total, status: 'owed' });
    expect(provider.refunds()).toHaveLength(0);

    await app!.runJobs();

    expect(provider.refunds()).toEqual([
      {
        method: 'POST',
        path: '/refunds',
        authorization: `Bearer ${PROVIDER_KEY}`,
        idempotencyKey: `refund:${paymentId}:1`,
        body: { payment: paymentId, amount: total, reference: id },
      },
    ]);
    const pending = await readBooking(guest.token, id);
    expect(pending.body).toMatchObject({ status: 'cancelled', refund: { amount: total, status: 'pending' } });
    expect(pending.body.payment).toMatchObject({ status: 'paid', refunded: 0 });
  });

  it('reads refunded only once the provider says the refund succeeded, and the payment then shows what was refunded', async () => {
    await start();
    const { guest, id, paymentId, total } = await paidBooking('flexible', 7);
    await cancel(guest.token, id);
    await app!.runJobs();
    expect((await readBooking(guest.token, id)).body.refund.status).toBe('pending');

    expect((await deliver(refundEvent('refund.succeeded', 're_1', paymentId, total, id))).status).toBe(200);

    const read = await readBooking(guest.token, id);
    expect(read.body).toMatchObject({ status: 'cancelled', refund: { amount: total, status: 'refunded' } });
    expect(read.body.payment).toMatchObject({ status: 'paid', refunded: total });
    // The booking stays cancelled: the refund says where the money is, the status says what happened to the stay.
    await app!.runJobs();
    expect(provider.refunds()).toHaveLength(1);
  });

  it('refunds only what the policy owes back, and never more than was paid', async () => {
    await start();
    // A moderate stay three days away: the tourist tax in full, and half of the host’s lines.
    const { guest, id, paymentId, total } = await paidBooking('moderate', 3);

    const cancelled = await cancel(guest.token, id);
    const owed = cancelled.body.cancellation.refundable as number;

    expect(owed).toBeGreaterThan(0);
    expect(owed).toBeLessThan(total);
    expect(cancelled.body.refund).toEqual({ amount: owed, status: 'owed' });
    await app!.runJobs();
    expect(provider.refunds()).toEqual([
      expect.objectContaining({ body: { payment: paymentId, amount: owed, reference: id } }),
    ]);
    expect(provider.refunds()[0].body.amount as number).toBeLessThanOrEqual(total);
  });

  it('refunds the whole payment when the host cancels', async () => {
    await start();
    const { hostToken, guest, id, paymentId, total } = await paidBooking('strict', 0);

    const cancelled = await request('POST', `/bookings/${id}/cancel`, { token: hostToken });
    expect(cancelled.body.cancellation).toMatchObject({ by: 'host', refundable: total });
    await app!.runJobs();

    expect(provider.refunds()).toEqual([
      expect.objectContaining({ body: { payment: paymentId, amount: total, reference: id } }),
    ]);
    expect((await readBooking(guest.token, id)).body.refund).toEqual({ amount: total, status: 'pending' });
  });

  it('asks nothing for a paid booking that owes nothing back, and its refund stays owed', async () => {
    await start();
    // No tourist tax, and a strict stay starting today: a traveller who cancels is owed nothing at all.
    const { guest, id } = await paidBooking('strict', 0, { touristTax: false });

    const cancelled = await cancel(guest.token, id);
    expect(cancelled.body.refund).toEqual({ amount: 0, status: 'owed' });
    await app!.runJobs();

    expect(provider.refunds()).toHaveLength(0);
    expect((await readBooking(guest.token, id)).body.refund).toEqual({ amount: 0, status: 'owed' });
  });

  it('asks nothing for a booking cancelled before it was paid: its refund stays as the cancellation left it', async () => {
    await start();
    const { guest, id } = await confirmedBooking('flexible', 7);
    const cancelled = await cancel(guest.token, id);
    const owed = cancelled.body.refund as { amount: number; status: string };

    await app!.runJobs();

    expect(provider.refunds()).toHaveLength(0);
    const read = await readBooking(guest.token, id);
    expect(read.body).toMatchObject({ status: 'cancelled', refund: owed });
    expect(read.body.payment).toBeNull();
  });

  it('refunds a payment that succeeds after its booking was cancelled, what the cancellation owes back', async () => {
    await start();
    const booking = await confirmedBooking('flexible', 7);
    const paid = await pay(booking.guest.token, booking.id);
    await cancel(booking.guest.token, booking.id);
    // The provider takes the payment after the cancellation: it was paid before, so it is refunded.
    const total = (await readBooking(booking.guest.token, booking.id)).body.total as number;
    expect((await deliver(succeeded(paid.body.paymentId, total))).status).toBe(200);

    await app!.runJobs();

    expect(provider.refunds()).toEqual([
      expect.objectContaining({ body: { payment: paid.body.paymentId, amount: total, reference: booking.id } }),
    ]);
  });

  it('asks the provider again, with a new key, when it refuses the refund', async () => {
    await start();
    const { guest, id, paymentId, total } = await paidBooking('flexible', 7);
    await cancel(guest.token, id);
    provider.refusedRefunds = 1;

    await app!.runJobs();
    expect((await readBooking(guest.token, id)).body.refund.status).toBe('owed');
    await app!.runJobs();

    expect(provider.refunds().map(sent => sent.idempotencyKey)).toEqual([
      `refund:${paymentId}:1`,
      `refund:${paymentId}:2`,
    ]);
    expect(provider.refunds()[1].body).toEqual({ payment: paymentId, amount: total, reference: id });
    expect((await readBooking(guest.token, id)).body.refund.status).toBe('pending');
  });

  it('asks again with a new key once the provider says the refund failed, and never reads it refunded before that', async () => {
    await start();
    const { guest, id, paymentId, total } = await paidBooking('flexible', 7);
    await cancel(guest.token, id);
    await app!.runJobs();

    // The provider's first refund is `re_1`, as the stand-in opens them.
    expect((await deliver(refundEvent('refund.failed', 're_1', paymentId, total, id))).status).toBe(200);
    expect((await readBooking(guest.token, id)).body.refund.status).toBe('owed');
    await app!.runJobs();

    expect(provider.refunds().map(sent => sent.idempotencyKey)).toEqual([
      `refund:${paymentId}:1`,
      `refund:${paymentId}:2`,
    ]);
    expect((await readBooking(guest.token, id)).body.refund.status).toBe('pending');
  });

  it('keeps a refund the provider reports before it answers the request, so it is not asked again', async () => {
    await start();
    const { guest, id, paymentId, total } = await paidBooking('flexible', 7);
    await cancel(guest.token, id);

    // The webhook arrives before the answer to the request that opened the refund.
    expect((await deliver(refundEvent('refund.succeeded', 're_1', paymentId, total, id))).status).toBe(200);
    await app!.runJobs();

    expect(provider.refunds()).toHaveLength(0);
    expect((await readBooking(guest.token, id)).body.refund.status).toBe('refunded');
  });

  it('does not ask again for a refund still pending, nor once it succeeded', async () => {
    await start();
    const { guest, id, paymentId, total } = await paidBooking('flexible', 7);
    await cancel(guest.token, id);

    await app!.runJobs();
    await app!.runJobs();
    expect(provider.refunds()).toHaveLength(1);

    await deliver(refundEvent('refund.succeeded', 're_1', paymentId, total, id));
    await app!.runJobs();
    expect(provider.refunds()).toHaveLength(1);
  });

  it('sends a refund that got no answer again with the same key, which the provider answers with its first answer', async () => {
    await start();
    const { guest, id, paymentId } = await paidBooking('flexible', 7);
    await cancel(guest.token, id);
    provider.loseNextAnswer = true;

    await app!.runJobs();
    await app!.runJobs();

    expect(provider.refunds().map(sent => sent.idempotencyKey)).toEqual([
      `refund:${paymentId}:1`,
      `refund:${paymentId}:1`,
    ]);
    expect((await readBooking(guest.token, id)).body.refund.status).toBe('pending');
  });
});
