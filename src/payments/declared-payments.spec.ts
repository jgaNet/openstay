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

interface Account {
  id: string;
  email: string;
  token: string;
}

const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'flexible',
};

const DAY_MS = 86_400_000;

/** The date `days` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
const daysFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

const sleep = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

describe('a host declares a booking paid, outside OpenStay', () => {
  let folder: string;
  let databasePath: string;
  let provider: StandInProvider;
  let app: Application | undefined;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-declared-'));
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

  /** Starts the application on the test's database, with the stand-in provider. */
  async function start(options: { paymentTtlSeconds?: number } = {}): Promise<Application> {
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
  async function restart(): Promise<Application> {
    await app?.stop();
    return start();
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

  async function accountWith(roles: string[]): Promise<Account> {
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

  /** Books a stay of 3 nights, 2 guests, starting `startsIn` days from today, for `guest`, and returns the booking's id. */
  async function bookingBy(guest: Account, listing: string, startsIn = 10): Promise<string> {
    const asked = await request('POST', '/quotes', {
      token: guest.token,
      body: { listingId: listing, checkIn: daysFromToday(startsIn), checkOut: daysFromToday(startsIn + 3), guests: 2 },
    });
    expect(asked.status).toBe(201);
    const booked = await request('POST', '/bookings', { token: guest.token, body: { quoteId: asked.body.id } });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  const readBooking = (token: string, id: string) => request('GET', `/bookings/${id}`, { token });
  const declare = (token: string, id: string) => request('POST', `/bookings/${id}/declare-paid`, { token });
  const pay = (token: string, id: string) => request('POST', `/bookings/${id}/pay`, { token });
  const cancel = (token: string, id: string) => request('POST', `/bookings/${id}/cancel`, { token });
  const refund = (token: string, id: string) =>
    request('POST', `/bookings/${id}/refunds`, { token, body: { amount: 100, reason: 'Storm' } });
  const changeDates = (token: string, id: string, checkIn: string, checkOut: string) =>
    request('POST', `/bookings/${id}/change-dates`, { token, body: { checkIn, checkOut } });

  /** Has the provider enable the host's payout account. */
  async function enablePayouts(hostAccount: Account): Promise<void> {
    const opened = await request('POST', '/hosts/me/payout-account', { token: hostAccount.token });
    expect([200, 201]).toContain(opened.status);
    const id = opened.body.id as string;
    expect((await deliver(event('account.updated', { id, status: 'enabled' }))).status).toBe(200);
  }

  it('reads a due booking its host declared paid as declared, unverified, for its total', async () => {
    await start();
    const hostAccount = await host();
    const guest = await traveller();
    const id = await bookingBy(guest, await listingIn(hostAccount.token));
    const total = (await readBooking(guest.token, id)).body.total as number;

    const declared = await declare(hostAccount.token, id);

    expect(declared.status).toBe(200);
    expect(declared.body).toMatchObject({ id, status: 'confirmed' });
    expect(declared.body.payment).toEqual({
      status: 'declared',
      amount: total,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });
    expect((await readBooking(guest.token, id)).body.payment).toEqual(declared.body.payment);
    expect((await readBooking(hostAccount.token, id)).body.payment).toEqual(declared.body.payment);
  });

  it('lets a manager of the listing’s organisation declare it, and refuses everyone else who can see it', async () => {
    await start();
    const owner = await host();
    const created = await request('POST', '/organisations', { token: owner.token, body: { name: 'Harbour Stays' } });
    const organisation = created.body.id as string;
    const listing = await listingIn(owner.token);
    expect(
      (
        await request('POST', `/listings/${listing}/move-to-organisation`, {
          token: owner.token,
          body: { organisationId: organisation },
        })
      ).status,
    ).toBe(200);
    const manager = await traveller();
    const viewer = await traveller();
    for (const [member, role] of [
      [manager, 'manager'],
      [viewer, 'viewer'],
    ] as const) {
      const added = await request('POST', `/organisations/${organisation}/members`, {
        token: owner.token,
        body: { email: member.email, role },
      });
      expect(added.status).toBeLessThan(300);
    }
    const guest = await traveller();
    const stranger = await host();
    const id = await bookingBy(guest, listing);

    expect((await declare(viewer.token, id)).status).toBe(403);
    expect((await declare(guest.token, id)).status).toBe(403);
    expect((await declare(stranger.token, id)).status).toBe(404);
    expect((await declare(manager.token, id)).status).toBe(200);
    expect((await readBooking(guest.token, id)).body.payment).toMatchObject({ status: 'declared', verified: false });
  });

  it('never lets a declared booking be paid through the provider', async () => {
    await start();
    const hostAccount = await host();
    const guest = await traveller();
    const id = await bookingBy(guest, await listingIn(hostAccount.token));
    expect((await declare(hostAccount.token, id)).status).toBe(200);

    const paid = await pay(guest.token, id);

    expect(paid.status).toBe(409);
    expect(paid.body).toEqual({
      error: 'the booking is declared paid by its host, so it is not paid through the provider',
    });
    expect(provider.payments()).toEqual([]);
    expect((await readBooking(guest.token, id)).body.payment).toMatchObject({ status: 'declared' });
  });

  it('does not lapse a declared booking past its time to pay, though one left unpaid lapses', async () => {
    await start({ paymentTtlSeconds: 1 });
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token);
    const guest = await traveller();
    const declaredId = await bookingBy(guest, listing, 10);
    const unpaidId = await bookingBy(guest, listing, 20);
    expect((await declare(hostAccount.token, declaredId)).status).toBe(200);

    await sleep(1100);
    await app!.runJobs();

    expect((await readBooking(guest.token, declaredId)).body).toMatchObject({
      status: 'confirmed',
      payment: { status: 'declared' },
    });
    expect((await readBooking(guest.token, unpaidId)).body.status).toBe('lapsed');
  });

  it('is verified only for a payment the provider said succeeded', async () => {
    await start();
    const hostAccount = await host();
    const guest = await traveller();
    const id = await bookingBy(guest, await listingIn(hostAccount.token));
    const total = (await readBooking(guest.token, id)).body.total as number;

    const paid = await pay(guest.token, id);
    expect(paid.status).toBe(201);
    expect((await readBooking(guest.token, id)).body.payment).toMatchObject({ status: 'pending', verified: false });

    const succeeded = event('payment.succeeded', {
      id: paid.body.paymentId,
      amount: total,
      reference: id,
      status: 'succeeded',
      fee: 100,
    });
    expect((await deliver(succeeded)).status).toBe(200);
    expect((await readBooking(guest.token, id)).body.payment).toMatchObject({ status: 'paid', verified: true });
  });

  it('refuses to declare a booking whose payment is not due', async () => {
    await start();
    const hostAccount = await host();
    const guest = await traveller();
    const listing = await listingIn(hostAccount.token);
    const requestListing = await listingIn(hostAccount.token, 'request');

    const underWay = await bookingBy(guest, listing, 10);
    expect((await pay(guest.token, underWay)).status).toBe(201);
    expect((await declare(hostAccount.token, underWay)).body).toEqual({
      error: "the booking's payment is pending, not due",
    });

    const paidId = await bookingBy(guest, listing, 20);
    const paid = await pay(guest.token, paidId);
    expect(
      (
        await deliver(
          event('payment.succeeded', {
            id: paid.body.paymentId,
            amount: 38500,
            reference: paidId,
            status: 'succeeded',
            fee: 100,
          }),
        )
      ).status,
    ).toBe(200);
    expect((await declare(hostAccount.token, paidId)).status).toBe(409);

    const declaredId = await bookingBy(guest, listing, 30);
    expect((await declare(hostAccount.token, declaredId)).status).toBe(200);
    expect((await declare(hostAccount.token, declaredId)).status).toBe(409);

    const waiting = await bookingBy(guest, requestListing, 40);
    expect((await declare(hostAccount.token, waiting)).body).toEqual({
      error: 'the booking is requested, not confirmed',
    });

    const cancelledId = await bookingBy(guest, listing, 50);
    expect((await cancel(guest.token, cancelledId)).status).toBe(200);
    expect((await declare(hostAccount.token, cancelledId)).body).toEqual({
      error: 'the booking is cancelled, not confirmed',
    });
  });

  it('refuses to change the dates of a declared booking', async () => {
    await start();
    const hostAccount = await host();
    const guest = await traveller();
    const id = await bookingBy(guest, await listingIn(hostAccount.token));
    expect((await declare(hostAccount.token, id)).status).toBe(200);

    const moved = await changeDates(guest.token, id, daysFromToday(11), daysFromToday(14));

    expect(moved.status).toBe(409);
    expect(moved.body).toEqual({
      error: 'the booking is being paid, is paid or is declared paid, so its dates cannot change',
    });
  });

  it('is cancelled without any refund asked of the provider, and no host refund of it is made', async () => {
    await start();
    const hostAccount = await host();
    const guest = await traveller();
    const id = await bookingBy(guest, await listingIn(hostAccount.token));
    expect((await declare(hostAccount.token, id)).status).toBe(200);

    expect((await cancel(guest.token, id)).status).toBe(200);
    await app!.runJobs();

    expect(provider.refunds()).toEqual([]);
    expect((await request('GET', `/bookings/${id}/refunds`, { token: guest.token })).body).toEqual([]);
    expect((await refund(hostAccount.token, id)).body).toEqual({ error: 'only a paid booking can be refunded' });
  });

  it('pays its host nothing, even once its check-in has begun', async () => {
    await start();
    const hostAccount = await host();
    await enablePayouts(hostAccount);
    const guest = await traveller();
    const id = await bookingBy(guest, await listingIn(hostAccount.token), 0);
    expect((await declare(hostAccount.token, id)).status).toBe(200);

    await app!.runJobs();

    expect(provider.payouts()).toEqual([]);
    expect((await request('GET', '/hosts/me/payouts', { token: hostAccount.token })).body).toEqual([]);
  });

  it('keeps a declared booking declared through a restart', async () => {
    await start();
    const hostAccount = await host();
    const guest = await traveller();
    const id = await bookingBy(guest, await listingIn(hostAccount.token));
    const declared = await declare(hostAccount.token, id);

    await restart();

    expect((await readBooking(guest.token, id)).body.payment).toEqual(declared.body.payment);
  });
});
