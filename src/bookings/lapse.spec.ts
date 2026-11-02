import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';
import { jobsIntervalFromEnvironment } from '../jobs';
import {
  event,
  nowSeconds,
  PASSWORD,
  PROVIDER_KEY,
  SECRET,
  signature,
  StandInProvider,
} from '../payments/test-helpers';
import { DEFAULT_PAYMENT_TTL_SECONDS, paymentTtlFromEnvironment } from './lapse';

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
const daysFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

describe('a booking that is not paid in time', () => {
  let folder: string;
  let databasePath: string;
  let provider: StandInProvider;
  let app: Application | undefined;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-lapse-'));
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
  async function start(
    options: { paymentTtlSeconds?: number; jobsIntervalSeconds?: number } = {},
  ): Promise<Application> {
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
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  const statusInDatabase = (bookingId: string) =>
    withDatabase(database => database.prepare('SELECT status FROM bookings WHERE id = ?').get(bookingId)) as {
      status: string;
    };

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

  /** Books a stay of 3 nights, 2 guests, starting `startsIn` days from today, and returns the booking's id. */
  async function bookedStay(token: string, listingId: string, startsIn = 10): Promise<string> {
    const asked = await request('POST', '/quotes', {
      token,
      body: { listingId, checkIn: daysFromToday(startsIn), checkOut: daysFromToday(startsIn + 3), guests: 2 },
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
  const pay = (token: string, id: string) => request('POST', `/bookings/${id}/pay`, { token });
  const succeeded = (paymentId: string, fee: number, created?: number) =>
    event(
      'payment.succeeded',
      { id: paymentId, amount: 38500, reference: 'booking', status: 'succeeded', fee },
      created,
    );

  it('owes a booking confirmed at once its total, due by the payment time limit from its confirmation', async () => {
    await start({ paymentTtlSeconds: 600 });
    const { guest, id } = await confirmedBooking();

    const before = Date.now();
    const read = await readBooking(guest.token, id);
    const dueBy = Date.parse(read.body.payment.dueBy);

    expect(read.body.payment).toEqual({
      status: 'due',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });
    expect(dueBy).toBeGreaterThanOrEqual(before + 600_000 - 1000);
    expect(dueBy).toBeLessThanOrEqual(Date.now() + 600_000);
  });

  it('owes the default time limit of an hour when none is set', async () => {
    await start();
    const { guest, id } = await confirmedBooking();

    const read = await readBooking(guest.token, id);

    const remaining = Date.parse(read.body.payment.dueBy) - Date.now();
    expect(remaining).toBeGreaterThan((DEFAULT_PAYMENT_TTL_SECONDS - 5) * 1000);
    expect(remaining).toBeLessThanOrEqual(DEFAULT_PAYMENT_TTL_SECONDS * 1000);
  });

  it('gives a request the time limit from the moment its host accepts it, not from when it was made', async () => {
    await start({ paymentTtlSeconds: 600 });
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'request');
    const guest = await traveller();
    const id = await bookedStay(guest.token, listing);
    await new Promise(resolve => setTimeout(resolve, 1100));

    const accepted = Date.now();
    await request('POST', `/bookings/${id}/accept`, { token: hostAccount.token });

    const dueBy = Date.parse((await readBooking(guest.token, id)).body.payment.dueBy);
    expect(dueBy).toBeGreaterThanOrEqual(accepted + 600_000 - 1000);
    expect(dueBy).toBeLessThanOrEqual(Date.now() + 600_000);
  });

  it('lapses once its time to pay has passed, with nobody acting: nights free, history a lapsed step by nobody', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token);
    const guest = await traveller();
    const id = await bookedStay(guest.token, listing);
    const deadline = ago(1000);
    setDueBy(id, deadline);

    const read = await readBooking(guest.token, id);
    expect(read.body.status).toBe('lapsed');
    expect(read.body.payment).toBeNull();
    expect(read.body).not.toHaveProperty('cancellation');
    expect(read.body.contact).toEqual({ email: hostAccount.email });

    const history = await request('GET', `/bookings/${id}/history`, { token: guest.token });
    expect(history.body.slice(-1)).toEqual([{ status: 'lapsed', by: null, at: deadline }]);

    // The nights are free again: another traveller books the same stay.
    const other = await traveller();
    const again = await bookedStay(other.token, listing);
    expect(again).toEqual(expect.any(String));
  });

  it('is no longer paid, cancelled or changed once lapsed', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    setDueBy(id, ago(1000));

    const paid = await pay(guest.token, id);
    const cancelled = await request('POST', `/bookings/${id}/cancel`, { token: guest.token });
    const changed = await request('POST', `/bookings/${id}/change-dates`, {
      token: guest.token,
      body: { checkIn: daysFromToday(20), checkOut: daysFromToday(22) },
    });

    expect(paid.status).toBe(409);
    expect(cancelled.status).toBe(409);
    expect(cancelled.body.error).toMatch(/lapsed/);
    expect(changed.status).toBe(409);
    expect((await readBooking(guest.token, id)).body.status).toBe('lapsed');
  });

  it('gives no payment page to a lapsed booking, even one whose payment was still under way', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    await pay(guest.token, id);
    setDueBy(id, ago(1000));

    const read = await readBooking(guest.token, id);
    const repeated = await pay(guest.token, id);

    expect(read.body.status).toBe('lapsed');
    expect(read.body.payment).toEqual({
      status: 'pending',
      amount: 38500,
      fee: 0,
      refunded: 0,
      verified: false,
      disputed: false,
      dueBy: expect.any(String),
    });
    expect(repeated.status).toBe(409);
  });

  it('is lapsed by the work nobody asks for, without anyone reading it', async () => {
    await start();
    const { id } = await confirmedBooking();
    setDueBy(id, ago(1000));

    await app!.runJobs();

    expect(statusInDatabase(id).status).toBe('lapsed');
  });

  it('lapses it at every interval of the work nobody asks for, once the server runs', async () => {
    await start({ jobsIntervalSeconds: 1 });
    const { id } = await confirmedBooking();
    setDueBy(id, ago(1000));

    const deadline = Date.now() + 5000;
    while (statusInDatabase(id).status !== 'lapsed' && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    expect(statusInDatabase(id).status).toBe('lapsed');
  });

  it('keeps a booking paid in time confirmed, even when the deadline passes after the payment', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;
    expect((await deliver(succeeded(paymentId, 1234))).status).toBe(200);
    setDueBy(id, ago(1000));

    await app!.runJobs();
    const read = await readBooking(guest.token, id);

    expect(read.body.status).toBe('confirmed');
    expect(read.body.payment).toEqual({
      status: 'paid',
      amount: 38500,
      fee: 1234,
      refunded: 0,
      verified: true,
      disputed: false,
      dueBy: expect.any(String),
    });
    expect(provider.refunds()).toHaveLength(0);
  });

  it('keeps a payment that succeeded before its deadline and was delivered after it: the booking stays confirmed', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;
    setDueBy(id, ago(30_000));

    // The provider says it succeeded two minutes ago, before the deadline, and the webhook arrives now.
    expect((await deliver(succeeded(paymentId, 1234, nowSeconds() - 120))).status).toBe(200);

    expect((await readBooking(guest.token, id)).body.status).toBe('confirmed');
    expect(provider.refunds()).toHaveLength(0);
  });

  it('lapses a booking whose payment succeeds after its deadline, and refunds that payment in full', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;
    setDueBy(id, ago(60_000));

    // The provider says it succeeded just now, after the deadline: the booking lapses at the deadline, so the payment is late.
    expect((await deliver(succeeded(paymentId, 1234))).status).toBe(200);
    const read = await readBooking(guest.token, id);
    expect(read.body.status).toBe('lapsed');
    expect(read.body.payment).toEqual({
      status: 'paid',
      amount: 38500,
      fee: 1234,
      refunded: 0,
      verified: true,
      disputed: false,
      dueBy: expect.any(String),
    });

    await app!.runJobs();

    expect(provider.refunds()).toEqual([
      {
        method: 'POST',
        path: '/refunds',
        authorization: `Bearer ${PROVIDER_KEY}`,
        idempotencyKey: `refund:${paymentId}:1`,
        body: { payment: paymentId, amount: 38500, reference: id },
      },
    ]);
    expect((await readBooking(guest.token, id)).body.status).toBe('lapsed');
  });

  it('refunds a payment that succeeds for a booking already lapsed, once, and not again', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;
    setDueBy(id, ago(1000));
    await readBooking(guest.token, id);

    expect((await deliver(succeeded(paymentId, 1234))).status).toBe(200);
    await app!.runJobs();
    await app!.runJobs();

    expect(provider.refunds()).toHaveLength(1);
    expect((await readBooking(guest.token, id)).body.status).toBe('lapsed');
  });

  it('asks the provider again, with a new key, when it refuses a refund', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;
    setDueBy(id, ago(1000));
    await deliver(succeeded(paymentId, 1234));
    provider.refusedRefunds = 1;

    await app!.runJobs();
    await app!.runJobs();

    expect(provider.refunds().map(sent => sent.idempotencyKey)).toEqual([
      `refund:${paymentId}:1`,
      `refund:${paymentId}:2`,
    ]);
    expect(provider.refunds()[1].body).toEqual({ payment: paymentId, amount: 38500, reference: id });
  });

  it('sends a refund that got no answer again with the same key, which the provider answers with its first answer', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;
    setDueBy(id, ago(1000));
    await deliver(succeeded(paymentId, 1234));
    provider.loseNextAnswer = true;

    await app!.runJobs();
    await app!.runJobs();

    expect(provider.refunds().map(sent => sent.idempotencyKey)).toEqual([
      `refund:${paymentId}:1`,
      `refund:${paymentId}:1`,
    ]);
    // Once the provider has answered, the refund is kept and not asked again.
    await app!.runJobs();
    expect(provider.refunds()).toHaveLength(2);
  });

  it('asks again with a new key once the provider says a refund failed', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;
    setDueBy(id, ago(1000));
    await deliver(succeeded(paymentId, 1234));
    await app!.runJobs();

    // The provider's first refund is `re_1`, as the stand-in opens them.
    const failed = await deliver(
      event('refund.failed', { id: 're_1', payment: paymentId, amount: 38500, reference: id, status: 'failed' }),
    );
    expect(failed.status).toBe(200);
    await app!.runJobs();

    expect(provider.refunds().map(sent => sent.idempotencyKey)).toEqual([
      `refund:${paymentId}:1`,
      `refund:${paymentId}:2`,
    ]);
  });

  it('does not ask again for a refund the provider says succeeded', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;
    setDueBy(id, ago(1000));
    await deliver(succeeded(paymentId, 1234));
    await app!.runJobs();

    const succeededRefund = event('refund.succeeded', {
      id: 're_1',
      payment: paymentId,
      amount: 38500,
      reference: id,
      status: 'succeeded',
    });
    expect((await deliver(succeededRefund)).status).toBe(200);
    await app!.runJobs();

    expect(provider.refunds()).toHaveLength(1);
  });

  it('keeps a refund the provider reports before it answers the request, so it is not asked again', async () => {
    await start();
    const { guest, id } = await confirmedBooking();
    const { paymentId } = (await pay(guest.token, id)).body;
    setDueBy(id, ago(1000));
    await deliver(succeeded(paymentId, 1234));
    // The webhook for the refund arrives before the answer to the request that opened it.
    await deliver(
      event('refund.succeeded', { id: 're_1', payment: paymentId, amount: 38500, reference: id, status: 'succeeded' }),
    );

    await app!.runJobs();

    expect(provider.refunds()).toHaveLength(0);
    expect(withDatabase(database => database.prepare('SELECT status FROM refunds WHERE id = ?').get('re_1'))).toEqual({
      status: 'succeeded',
    });
  });
});

describe('the payment time limit and the work interval, from the environment', () => {
  it('is an hour unless PAYMENT_TTL_SECONDS is set to whole seconds', () => {
    expect(paymentTtlFromEnvironment(undefined)).toBe(3600);
    expect(paymentTtlFromEnvironment('')).toBe(3600);
    expect(paymentTtlFromEnvironment('900')).toBe(900);
  });

  it('refuses a time limit that is not a whole number of seconds, 1 or more', () => {
    expect(() => paymentTtlFromEnvironment('0')).toThrow('PAYMENT_TTL_SECONDS must be a whole number of seconds');
    expect(() => paymentTtlFromEnvironment('an hour')).toThrow('PAYMENT_TTL_SECONDS');
  });

  it('runs the work nobody asks for every minute unless JOBS_INTERVAL_SECONDS is set', () => {
    expect(jobsIntervalFromEnvironment(undefined)).toBe(60);
    expect(jobsIntervalFromEnvironment('5')).toBe(5);
    expect(() => jobsIntervalFromEnvironment('-1')).toThrow('JOBS_INTERVAL_SECONDS must be a whole number of seconds');
  });
});
