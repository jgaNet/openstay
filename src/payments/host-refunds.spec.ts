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

describe('a host refunds a paid booking through the provider', () => {
  let folder: string;
  let databasePath: string;
  let provider: StandInProvider;
  let app: Application | undefined;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-host-refunds-'));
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

  async function accountWith(roles: string[]): Promise<{ id: string; email: string; token: string }> {
    const email = `account-${randomUUID()}@example.com`;
    const created = await request('POST', '/accounts', { body: { email, password: PASSWORD, roles } });
    expect(created.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: PASSWORD } });
    return { id: created.body.id as string, email, token: signedIn.body.token as string };
  }

  /** A published listing for `token`, with a tourist tax, so a cancellation owes back more than the host's lines alone. */
  async function listingIn(token: string, policy: string): Promise<string> {
    const created = await request('POST', '/listings', { token, body: { ...DESCRIPTION, cancellationPolicy: policy } });
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    const taxed = await request('PUT', `/listings/${id}/tourist-tax`, { token, body: { perGuestPerNight: 500 } });
    expect(taxed.status).toBe(200);
    return id;
  }

  /** A confirmed booking on `listing` for a stay of 3 nights for 2 guests, starting `startsIn` days from today. */
  async function bookingOn(listing: string, startsIn: number) {
    const guest = await accountWith(['traveller']);
    const asked = await request('POST', '/quotes', {
      token: guest.token,
      body: { listingId: listing, checkIn: daysFromToday(startsIn), checkOut: daysFromToday(startsIn + 3), guests: 2 },
    });
    expect(asked.status).toBe(201);
    const booked = await request('POST', '/bookings', { token: guest.token, body: { quoteId: asked.body.id } });
    expect(booked.status).toBe(201);
    return { guest, id: booked.body.id as string };
  }

  const readBooking = (token: string, id: string) => request('GET', `/bookings/${id}`, { token });
  const cancel = (token: string, id: string) => request('POST', `/bookings/${id}/cancel`, { token });
  const pay = (token: string, id: string) => request('POST', `/bookings/${id}/pay`, { token });
  const refund = (token: string, id: string, body: unknown) =>
    request('POST', `/bookings/${id}/refunds`, { token, body });
  const refundsOf = (token: string, id: string) => request('GET', `/bookings/${id}/refunds`, { token });
  const succeeded = (paymentId: string, bookingId: string, amount: number) =>
    event('payment.succeeded', { id: paymentId, amount, reference: bookingId, status: 'succeeded', fee: 1234 });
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

  /** A booking on `listing`, paid through the provider. */
  async function paidBookingOn(listing: string, startsIn: number) {
    const booking = await bookingOn(listing, startsIn);
    const paid = await pay(booking.guest.token, booking.id);
    expect(paid.status).toBe(201);
    const total = (await readBooking(booking.guest.token, booking.id)).body.total as number;
    expect((await deliver(succeeded(paid.body.paymentId, booking.id, total))).status).toBe(200);
    return { ...booking, paymentId: paid.body.paymentId as string, total };
  }

  /** A host with a listing and a paid booking of it, starting `startsIn` days from today under `policy`. */
  async function paidBooking(policy: string, startsIn: number) {
    const host = await accountWith(['host']);
    const listing = await listingIn(host.token, policy);
    return { host, listing, ...(await paidBookingOn(listing, startsIn)) };
  }

  it('refunds part of a paid booking as its host, asks the provider for it, and lists it until the provider says it succeeded', async () => {
    await start();
    const { host, guest, id, paymentId } = await paidBooking('strict', 0);

    const given = await refund(host.token, id, { amount: 1000, reason: 'Broken shower' });
    expect(given.status).toBe(201);
    expect(given.body).toEqual({ id: expect.any(String) });
    expect(provider.refunds()).toEqual([
      {
        method: 'POST',
        path: '/refunds',
        authorization: `Bearer ${PROVIDER_KEY}`,
        idempotencyKey: `refund:${given.body.id as string}:1`,
        body: { payment: paymentId, amount: 1000, reference: id },
      },
    ]);
    const listed = await refundsOf(guest.token, id);
    expect(listed.body).toEqual([
      {
        id: given.body.id,
        amount: 1000,
        reason: 'Broken shower',
        by: host.id,
        status: 'pending',
        at: expect.any(String),
      },
    ]);

    expect((await deliver(refundEvent('refund.succeeded', 're_1', paymentId, 1000, id))).status).toBe(200);

    expect((await refundsOf(host.token, id)).body).toEqual([expect.objectContaining({ status: 'refunded' })]);
    expect((await readBooking(guest.token, id)).body.payment).toMatchObject({ status: 'paid', refunded: 1000 });
  });

  it('lets a manager of the listing’s organisation refund, and refuses a viewer, the traveller and anyone else', async () => {
    await start();
    const owner = await accountWith(['host']);
    const organisation = (
      await request('POST', '/organisations', { token: owner.token, body: { name: 'Harbour Stays Ltd' } })
    ).body.id as string;
    const listing = await listingIn(owner.token, 'strict');
    expect(
      (
        await request('POST', `/listings/${listing}/move-to-organisation`, {
          token: owner.token,
          body: { organisationId: organisation },
        })
      ).status,
    ).toBe(200);
    const manager = await accountWith(['host']);
    const viewer = await accountWith(['host']);
    await request('POST', `/organisations/${organisation}/members`, {
      token: owner.token,
      body: { email: manager.email, role: 'manager' },
    });
    await request('POST', `/organisations/${organisation}/members`, {
      token: owner.token,
      body: { email: viewer.email, role: 'viewer' },
    });
    const booking = await paidBookingOn(listing, 0);
    const stranger = await accountWith(['host']);

    const byViewer = await refund(viewer.token, booking.id, { amount: 100, reason: 'Late check-out' });
    expect(byViewer).toEqual({
      status: 403,
      body: { error: 'only its host or a manager of its organisation can refund a booking' },
    });
    const byTraveller = await refund(booking.guest.token, booking.id, { amount: 100, reason: 'Late check-out' });
    expect(byTraveller.status).toBe(403);
    expect((await refund(stranger.token, booking.id, { amount: 100, reason: 'Late check-out' })).status).toBe(404);

    const byManager = await refund(manager.token, booking.id, { amount: 100, reason: 'Late check-out' });
    expect(byManager.status).toBe(201);
    expect((await refundsOf(booking.guest.token, booking.id)).body).toEqual([
      expect.objectContaining({ by: manager.id, amount: 100 }),
    ]);
    expect(provider.refunds()).toHaveLength(1);
  });

  it('refuses a booking that is not paid, and an amount or reason out of range, before asking the provider', async () => {
    await start();
    const host = await accountWith(['host']);
    const listing = await listingIn(host.token, 'strict');
    const unpaid = await bookingOn(listing, 0);

    expect(await refund(host.token, unpaid.id, { amount: 100, reason: 'Broken shower' })).toEqual({
      status: 409,
      body: { error: 'only a paid booking can be refunded' },
    });

    const paid = await paidBookingOn(listing, 10);
    const refused = [
      { amount: 0, reason: 'Broken shower' },
      { amount: 1.5, reason: 'Broken shower' },
      { amount: '100', reason: 'Broken shower' },
      { amount: -5, reason: 'Broken shower' },
      { reason: 'Broken shower' },
      { amount: 100, reason: '' },
      { amount: 100, reason: '   ' },
      { amount: 100, reason: 'x'.repeat(201) },
      { amount: 100 },
    ];
    for (const body of refused) {
      expect((await refund(host.token, paid.id, body)).status).toBe(400);
    }
    expect((await refund(host.token, paid.id, { amount: 1, reason: 'x'.repeat(200) })).status).toBe(201);
    expect(provider.refunds()).toHaveLength(1);
  });

  it('refuses a refund that, with the others, would be more than was paid', async () => {
    await start();
    const { host, id, total } = await paidBooking('strict', 0);

    expect((await refund(host.token, id, { amount: total - 1000, reason: 'Broken shower' })).status).toBe(201);
    expect(await refund(host.token, id, { amount: 1001, reason: 'Storm' })).toEqual({
      status: 409,
      body: { error: 'only 1000 cents are left to refund of this booking' },
    });
    expect((await refund(host.token, id, { amount: 1000, reason: 'Storm' })).status).toBe(201);
    expect((await refund(host.token, id, { amount: 1, reason: 'Storm' })).status).toBe(409);
    expect(provider.refunds().map(sent => sent.body.amount)).toEqual([total - 1000, 1000]);
  });

  it('refuses the second of two refunds made at the same moment when both together would be more than was paid', async () => {
    await start();
    const { host, id, total } = await paidBooking('strict', 0);

    const [first, second] = await Promise.all([
      refund(host.token, id, { amount: total, reason: 'Broken shower' }),
      refund(host.token, id, { amount: total, reason: 'Storm' }),
    ]);

    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expect(provider.refunds()).toHaveLength(1);
    expect((await refundsOf(host.token, id)).body).toHaveLength(1);
  });

  it('keeps the cancellation’s refund within what was paid, with the host’s refund counted first', async () => {
    await start();
    // A flexible stay three days away: a cancellation owes back the whole payment.
    const { host, guest, id, paymentId, total } = await paidBooking('flexible', 7);
    expect((await cancel(guest.token, id)).body.refund).toEqual({ amount: total, status: 'owed' });

    const given = await refund(host.token, id, { amount: 4000, reason: 'Broken shower' });
    expect(given.status).toBe(201);
    await app!.runJobs();

    expect(provider.refunds().map(sent => [sent.idempotencyKey, sent.body.amount])).toEqual([
      [`refund:${given.body.id as string}:1`, 4000],
      [`refund:${paymentId}:1`, total - 4000],
    ]);
    const listed = (await refundsOf(guest.token, id)).body as { amount: number; status: string }[];
    expect(listed.reduce((sum, entry) => sum + entry.amount, 0)).toBe(total);
    expect((await readBooking(guest.token, id)).body.refund).toEqual({ amount: total, status: 'pending' });
  });

  it('lists the refunds oldest first, the cancellation’s with no account, and reads them for whoever may read the booking', async () => {
    await start();
    const { host, guest, id } = await paidBooking('flexible', 7);
    const stranger = await accountWith(['traveller']);
    const first = await refund(host.token, id, { amount: 1000, reason: 'Storm' });
    expect(first.status).toBe(201);
    await cancel(guest.token, id);
    await app!.runJobs();

    const listed = await refundsOf(guest.token, id);
    expect(listed.body).toEqual([
      { id: first.body.id, amount: 1000, reason: 'Storm', by: host.id, status: 'pending', at: expect.any(String) },
      {
        id: expect.any(String),
        amount: expect.any(Number),
        reason: null,
        by: null,
        status: 'pending',
        at: expect.any(String),
      },
    ]);
    expect((await refundsOf(host.token, id)).body).toEqual(listed.body);
    expect((await refundsOf(stranger.token, id)).status).toBe(404);
    expect((await request('GET', `/bookings/${id}/refunds`)).status).toBe(401);
  });

  it('asks again, as a new refund for the same amount, once the provider says a host’s refund failed', async () => {
    await start();
    const { host, guest, id, paymentId } = await paidBooking('strict', 0);
    const given = await refund(host.token, id, { amount: 1000, reason: 'Broken shower' });
    expect(given.status).toBe(201);

    expect((await deliver(refundEvent('refund.failed', 're_1', paymentId, 1000, id))).status).toBe(200);
    // Failed, the refund counts for nothing, but the same amount is owed again at once, so it is still kept within what was paid.
    const afterFailure = (await refundsOf(guest.token, id)).body as { id: string; status: string; amount: number }[];
    expect(afterFailure).toEqual([
      expect.objectContaining({ id: given.body.id, status: 'failed', amount: 1000 }),
      expect.objectContaining({ amount: 1000, status: 'pending' }),
    ]);
    const again = afterFailure[1].id;
    expect(again).not.toBe(given.body.id);

    await app!.runJobs();
    expect(provider.refunds().map(sent => sent.idempotencyKey)).toEqual([
      `refund:${given.body.id as string}:1`,
      `refund:${again}:1`,
    ]);
  });

  it('asks again with a new key when the provider refuses a host’s refund', async () => {
    await start();
    const { host, id } = await paidBooking('strict', 0);
    provider.refusedRefunds = 1;

    const given = await refund(host.token, id, { amount: 1000, reason: 'Broken shower' });
    expect(given.status).toBe(201);
    expect((await refundsOf(host.token, id)).body).toEqual([
      expect.objectContaining({ id: given.body.id, status: 'pending' }),
    ]);

    await app!.runJobs();
    expect(provider.refunds().map(sent => sent.idempotencyKey)).toEqual([
      `refund:${given.body.id as string}:1`,
      `refund:${given.body.id as string}:2`,
    ]);
    expect((await refundsOf(host.token, id)).body).toHaveLength(1);
  });

  it('sends a host’s refund that got no answer again with the same key, and keeps it until the provider answers', async () => {
    await start();
    const { host, id } = await paidBooking('strict', 0);
    provider.loseNextAnswer = true;

    const given = await refund(host.token, id, { amount: 1000, reason: 'Broken shower' });
    expect(given.status).toBe(201);
    await app!.runJobs();

    expect(provider.refunds().map(sent => sent.idempotencyKey)).toEqual([
      `refund:${given.body.id as string}:1`,
      `refund:${given.body.id as string}:1`,
    ]);
    expect((await refundsOf(host.token, id)).body).toEqual([
      expect.objectContaining({ id: given.body.id, status: 'pending' }),
    ]);
    await app!.runJobs();
    expect(provider.refunds()).toHaveLength(2);
  });

  it('is refused with 503 on a server with no payment provider', async () => {
    app = await createApplication({ databasePath, notifyUrl: '' });
    await app.start(0);
    const host = await accountWith(['host']);
    const listing = await listingIn(host.token, 'strict');
    const booking = await bookingOn(listing, 0);

    expect(await refund(host.token, booking.id, { amount: 100, reason: 'Broken shower' })).toEqual({
      status: 503,
      body: { error: 'refunds are not set up: the server has no payment provider' },
    });
  });
});
