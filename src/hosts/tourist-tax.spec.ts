import { DatabaseSync } from 'node:sqlite';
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
/** The tourist tax per guest and night the listings here declare: a stay of 2 guests for 3 nights is 3000. */
const TAX_PER_GUEST_PER_NIGHT = 500;
const TAX = 2 * 3 * TAX_PER_GUEST_PER_NIGHT;

const DAY_MS = 86_400_000;
/** The UTC day `days` from today, as `YYYY-MM-DD`. */
const dayFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
/** An ISO time `ms` before now. */
const ago = (ms: number): string => new Date(Date.now() - ms).toISOString();
/** A check-in ten days from today: the month these tests read. Ten days is never in the month forty days out. */
const SOON = 10;
const MONTH = dayFromToday(SOON).slice(0, 7);
const LATER = SOON + 40;

describe("a host's tourist tax: what it collected in each city over a month, by check-in", () => {
  let folder: string;
  let databasePath: string;
  let provider: StandInProvider;
  let app: Application | undefined;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-tourist-tax-'));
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

  /** Runs `work` on the database the application keeps, as a second connection to the same file. */
  function withDatabase<T>(work: (database: DatabaseSync) => T): T {
    const database = new DatabaseSync(databasePath);
    try {
      return work(database);
    } finally {
      database.close();
    }
  }

  /** Sets when a booking owes its payment by, as if the time had come (or had not yet). */
  const setDueBy = (bookingId: string, dueBy: string) =>
    withDatabase(database =>
      database.prepare('UPDATE bookings SET payment_due_by = ? WHERE id = ?').run(dueBy, bookingId),
    );

  async function accountWith(roles: string[]): Promise<{ id: string; token: string }> {
    const email = `account-${randomUUID()}@example.com`;
    const created = await request('POST', '/accounts', { body: { email, password: PASSWORD, roles } });
    expect(created.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: PASSWORD } });
    return { id: created.body.id as string, token: signedIn.body.token as string };
  }

  /** A published listing for `token` in `city` under `policy`, with the tourist tax unless `touristTax` is false. */
  async function listingIn(
    token: string,
    { city = 'Lisbon', policy = 'flexible', touristTax = true } = {},
  ): Promise<string> {
    const created = await request('POST', '/listings', {
      token,
      body: { ...DESCRIPTION, city, cancellationPolicy: policy },
    });
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    if (touristTax) {
      const taxed = await request('PUT', `/listings/${id}/tourist-tax`, {
        token,
        body: { perGuestPerNight: TAX_PER_GUEST_PER_NIGHT },
      });
      expect(taxed.status).toBe(200);
    }
    return id;
  }

  /** A confirmed booking of `listing` for 3 nights for 2 guests, checking in `startsIn` days from today. */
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

  /** A booking of `listing` the traveller pays, which the provider says succeeded. */
  async function paidOn(listing: string, startsIn: number) {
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

  /** The traveller cancels their booking. The refunds it is owed are asked of the provider by the jobs, as `re_1` first. */
  const cancelByTraveller = (token: string, id: string) => request('POST', `/bookings/${id}/cancel`, { token });

  /** The provider's answer on the first refund of these tests, for `paymentId` of booking `bookingId`. */
  const refundEvent = (
    type: 'refund.succeeded' | 'refund.failed',
    paymentId: string,
    bookingId: string,
    amount: number,
  ) =>
    event(type, {
      id: 're_1',
      payment: paymentId,
      amount,
      reference: bookingId,
      status: type === 'refund.succeeded' ? 'succeeded' : 'failed',
    });

  const collected = (token: string | undefined, month: string) =>
    request('GET', `/hosts/me/tourist-tax?month=${month}`, { token });

  it('lists the tax of the paid bookings checking in during the month, per city in alphabetical order, and only the cities with something collected', async () => {
    await start();
    const host = await accountWith(['host']);
    const porto = await listingIn(host.token, { city: 'Porto' });
    const lisbonA = await listingIn(host.token, { city: 'Lisbon' });
    const lisbonB = await listingIn(host.token, { city: 'Lisbon' });
    const faro = await listingIn(host.token, { city: 'Faro', touristTax: false });
    await paidOn(porto, SOON);
    await paidOn(lisbonA, SOON);
    await paidOn(lisbonB, SOON);
    // Paid, but the city charges no tax on the stay: a city with nothing collected is not listed.
    await paidOn(faro, SOON);

    const read = await collected(host.token, MONTH);

    expect(read.status).toBe(200);
    expect(read.body).toEqual([
      { city: 'Lisbon', collected: 2 * TAX },
      { city: 'Porto', collected: TAX },
    ]);
  });

  it('counts a booking in the month of its check-in, not the month it was paid in', async () => {
    await start();
    const host = await accountWith(['host']);
    const lisbon = await listingIn(host.token, { city: 'Lisbon' });
    const porto = await listingIn(host.token, { city: 'Porto' });
    await paidOn(lisbon, SOON);
    await paidOn(porto, LATER);

    expect((await collected(host.token, MONTH)).body).toEqual([{ city: 'Lisbon', collected: TAX }]);
    expect((await collected(host.token, dayFromToday(LATER).slice(0, 7))).body).toEqual([
      { city: 'Porto', collected: TAX },
    ]);
  });

  it('counts nothing for a booking never paid, one whose payment is still pending, or one the host declared paid', async () => {
    await start();
    const host = await accountWith(['host']);
    // Each in the month read, on a listing of its own: the nights of one booking are not another's.
    await bookingOn(await listingIn(host.token), SOON);
    const pending = await bookingOn(await listingIn(host.token), SOON);
    expect((await request('POST', `/bookings/${pending.id}/pay`, { token: pending.guest.token })).status).toBe(201);
    const declared = await bookingOn(await listingIn(host.token), SOON);
    expect((await request('POST', `/bookings/${declared.id}/declare-paid`, { token: host.token })).status).toBe(200);

    expect((await collected(host.token, MONTH)).body).toEqual([]);
  });

  it('counts a cancelled booking’s tax while its refund is owed or pending, and nothing once the provider says it succeeded', async () => {
    await start();
    const host = await accountWith(['host']);
    // Strict, two days out: a traveller who cancels is owed back the tax and nothing of the host's lines.
    const listing = await listingIn(host.token, { policy: 'strict' });
    const booking = await paidOn(listing, 2);
    const soonMonth = dayFromToday(2).slice(0, 7);
    expect((await cancelByTraveller(booking.guest.token, booking.id)).status).toBe(200);

    // Owed, not yet asked of the provider: the tax is not refunded yet, so it counts.
    expect((await collected(host.token, soonMonth)).body).toEqual([{ city: 'Lisbon', collected: TAX }]);

    await app!.runJobs();
    expect((await collected(host.token, soonMonth)).body).toEqual([{ city: 'Lisbon', collected: TAX }]);

    expect((await deliver(refundEvent('refund.succeeded', booking.paymentId, booking.id, TAX))).status).toBe(200);
    expect((await collected(host.token, soonMonth)).body).toEqual([]);
  });

  it('counts a cancelled booking’s tax again when its refund failed', async () => {
    await start();
    const host = await accountWith(['host']);
    const listing = await listingIn(host.token, { policy: 'strict' });
    const booking = await paidOn(listing, 2);
    const soonMonth = dayFromToday(2).slice(0, 7);
    await cancelByTraveller(booking.guest.token, booking.id);
    await app!.runJobs();

    expect((await deliver(refundEvent('refund.failed', booking.paymentId, booking.id, TAX))).status).toBe(200);

    expect((await collected(host.token, soonMonth)).body).toEqual([{ city: 'Lisbon', collected: TAX }]);
  });

  it('gives back the tax before the host’s lines, so a refund of the whole stay leaves no tax collected', async () => {
    await start();
    const host = await accountWith(['host']);
    // Flexible, a week out: the traveller is owed back the tax and all of the host's lines, the whole payment.
    const listing = await listingIn(host.token, { policy: 'flexible' });
    const booking = await paidOn(listing, 7);
    const weekMonth = dayFromToday(7).slice(0, 7);
    const cancelled = await cancelByTraveller(booking.guest.token, booking.id);
    expect(cancelled.body.cancellation.refundable).toBeGreaterThan(TAX);
    await app!.runJobs();

    const refunded = cancelled.body.cancellation.refundable as number;
    expect((await deliver(refundEvent('refund.succeeded', booking.paymentId, booking.id, refunded))).status).toBe(200);

    expect((await collected(host.token, weekMonth)).body).toEqual([]);
  });

  it('counts nothing for a booking that lapsed, even when its payment came late and was refunded', async () => {
    await start();
    const host = await accountWith(['host']);
    await paidOn(await listingIn(host.token), SOON);
    const lapsed = await bookingOn(await listingIn(host.token), SOON);
    const paid = await request('POST', `/bookings/${lapsed.id}/pay`, { token: lapsed.guest.token });
    expect(paid.status).toBe(201);
    // Its time to pay runs out, so the booking lapses; then the provider reports the payment succeeded after all.
    setDueBy(lapsed.id, ago(60_000));
    expect((await collected(host.token, MONTH)).body).toEqual([{ city: 'Lisbon', collected: TAX }]);
    expect(
      (
        await deliver(
          event('payment.succeeded', {
            id: paid.body.paymentId,
            amount: lapsed.total,
            reference: lapsed.id,
            status: 'succeeded',
            fee: FEE,
          }),
        )
      ).status,
    ).toBe(200);
    await app!.runJobs();

    expect((await collected(host.token, MONTH)).body).toEqual([{ city: 'Lisbon', collected: TAX }]);
  });

  it('lists only the listings the signed-in host hosts', async () => {
    await start();
    const host = await accountWith(['host']);
    const other = await accountWith(['host']);
    await paidOn(await listingIn(host.token), SOON);
    await paidOn(await listingIn(other.token), SOON);

    expect((await collected(host.token, MONTH)).body).toEqual([{ city: 'Lisbon', collected: TAX }]);
  });

  it('refuses a traveller with 403, a signed-out caller with 401, and a month that is missing or not YYYY-MM with 400', async () => {
    await start();
    const host = await accountWith(['host']);
    const guest = await accountWith(['traveller']);

    expect((await collected(guest.token, MONTH)).status).toBe(403);
    expect((await collected(undefined, MONTH)).status).toBe(401);
    expect((await request('GET', '/hosts/me/tourist-tax', { token: host.token })).status).toBe(400);
    for (const month of ['2026-13', '2026-00', '2026-1', '2026-06-01', 'June']) {
      expect((await collected(host.token, month)).status).toBe(400);
    }
  });
});
