import { randomUUID } from 'node:crypto';
import { Application, createApplication } from '../app';
import { MIGRATIONS } from '../database';
import { event, PASSWORD, PROVIDER_KEY, SECRET, signature, StandInProvider } from './test-helpers';
import { newTestDatabase, TestDatabase, withConnection } from '../test-database';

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

/** The days of the week from Sunday, as `Date.getUTCDay` counts them. */
const SUNDAY_FIRST = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/**
 * Noon UTC on the first `weekday` on or after today: the time a round is run at, so a test can run a round on any day of the
 * week. A weekly schedule is decided by the day of the week the round runs on, in UTC.
 */
function noonUtcOn(weekday: string): Date {
  const at = new Date();
  at.setUTCHours(12, 0, 0, 0);
  at.setUTCDate(at.getUTCDate() + ((SUNDAY_FIRST.indexOf(weekday) - at.getUTCDay() + 7) % 7));
  return at;
}

/** The same weekday, a week on. */
const nextWeek = (at: Date): Date => new Date(at.getTime() + 7 * DAY_MS);

describe('a host chooses to be paid each booking as it is due, or weekly in one payout', () => {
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

  /** A published listing for `token`, with a tourist tax of 500 cents per guest and night. */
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
    const total = (await request('GET', `/bookings/${id}`, { token: guest.token })).body.total as number;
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
    return { id, total };
  }

  const readSchedule = (token: string) => request('GET', '/hosts/me/payout-schedule', { token });
  const setSchedule = (token: string, body: unknown) => request('PUT', '/hosts/me/payout-schedule', { token, body });
  const payoutsOf = (token: string) => request('GET', '/hosts/me/payouts', { token });

  it('a host is paid daily until it chooses otherwise, and reads back the schedule it set', async () => {
    await start();
    const host = await accountWith(['host']);
    expect((await readSchedule(host.token)).body).toEqual({ schedule: 'daily', weekday: null });

    const weekly = await setSchedule(host.token, { schedule: 'weekly', weekday: 'wednesday' });
    expect(weekly.status).toBe(200);
    expect(weekly.body).toEqual({ schedule: 'weekly', weekday: 'wednesday' });
    expect((await readSchedule(host.token)).body).toEqual({ schedule: 'weekly', weekday: 'wednesday' });

    // A daily schedule has no weekday: it reads `null`.
    expect((await setSchedule(host.token, { schedule: 'daily' })).body).toEqual({ schedule: 'daily', weekday: null });
    expect((await readSchedule(host.token)).body).toEqual({ schedule: 'daily', weekday: null });
  });

  it('refuses a schedule or weekday it does not know, a weekly schedule without a weekday, and a weekday with a daily one', async () => {
    await start();
    const host = await accountWith(['host']);

    expect((await setSchedule(host.token, { schedule: 'monthly' })).status).toBe(422);
    expect((await setSchedule(host.token, { schedule: 'weekly' })).status).toBe(400);
    expect((await setSchedule(host.token, { schedule: 'weekly', weekday: 'funday' })).status).toBe(422);
    expect((await setSchedule(host.token, { schedule: 'daily', weekday: 'monday' })).status).toBe(422);
    expect((await setSchedule(host.token, { weekday: 'monday' })).status).toBe(400);

    expect((await readSchedule(host.token)).body).toEqual({ schedule: 'daily', weekday: null });
  });

  it('only a host has a payout schedule, and only one who is signed in', async () => {
    await start();
    const traveller = await accountWith(['traveller']);

    expect((await readSchedule(traveller.token)).status).toBe(403);
    expect((await setSchedule(traveller.token, { schedule: 'daily' })).status).toBe(403);
    expect((await request('GET', '/hosts/me/payout-schedule')).status).toBe(401);
    expect((await request('PUT', '/hosts/me/payout-schedule', { body: { schedule: 'daily' } })).status).toBe(401);
  });

  it('pays a weekly host what is due on its weekday, in one payout that lists its bookings, and nothing on other days', async () => {
    await start();
    const host = await hostWithListing();
    const account = await enable(host);
    const first = await paidBookingOn(host.listing, 0);
    const second = await paidBookingOn(await listingIn(host.token), 0);
    expect((await setSchedule(host.token, { schedule: 'weekly', weekday: 'wednesday' })).status).toBe(200);

    await app!.runJobs(noonUtcOn('tuesday'));
    expect(provider.payouts()).toHaveLength(0);
    expect((await payoutsOf(host.token)).body).toEqual([]);

    await app!.runJobs(noonUtcOn('wednesday'));
    expect(provider.payouts()).toHaveLength(1);
    const [sent] = provider.payouts();
    expect(sent.body).toEqual({
      account,
      amount: first.total - FEE + (second.total - FEE),
      // Several bookings are paid, so the provider is given the payout's own id, not a booking's.
      reference: expect.any(String),
    });
    expect([first.id, second.id]).not.toContain(sent.body.reference);

    const listed = (await payoutsOf(host.token)).body as { id: string; bookingIds: string[]; status: string }[];
    expect(listed).toEqual([
      {
        id: sent.body.reference,
        bookingIds: expect.arrayContaining([first.id, second.id]),
        amount: first.total - FEE + (second.total - FEE),
        status: 'pending',
        at: expect.any(String),
      },
    ]);
    expect(listed[0].bookingIds).toHaveLength(2);

    // The rest of the week pays nothing more, and the next round on the weekday finds nothing left to pay.
    await app!.runJobs(noonUtcOn('thursday'));
    await app!.runJobs(noonUtcOn('wednesday'));
    expect(provider.payouts()).toHaveLength(1);
  });

  it('pays a weekly host’s single booking under the booking’s own id, on its weekday', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    await setSchedule(host.token, { schedule: 'weekly', weekday: 'friday' });

    await app!.runJobs(noonUtcOn('thursday'));
    expect(provider.payouts()).toHaveLength(0);

    await app!.runJobs(noonUtcOn('friday'));
    expect(provider.payouts().map(sent => sent.body.reference)).toEqual([booking.id]);
    const listed = (await payoutsOf(host.token)).body as { bookingIds: string[] }[];
    expect(listed.map(entry => entry.bookingIds)).toEqual([[booking.id]]);
  });

  it('pays a daily host each booking on the day it is due, whatever the weekday', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);

    await app!.runJobs(noonUtcOn('tuesday'));

    expect(provider.payouts().map(sent => sent.body.reference)).toEqual([booking.id]);
  });

  it('a booking due after its weekly host’s weekday waits for the next one', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    await setSchedule(host.token, { schedule: 'weekly', weekday: 'wednesday' });
    const wednesday = noonUtcOn('wednesday');
    await app!.runJobs(wednesday);

    const booking = await paidBookingOn(host.listing, 0);
    await app!.runJobs(new Date(wednesday.getTime() + DAY_MS));
    expect(provider.payouts()).toHaveLength(0);

    await app!.runJobs(nextWeek(wednesday));
    expect(provider.payouts().map(sent => sent.body.reference)).toEqual([booking.id]);
  });

  it('a booking due under a weekly schedule is paid once, when the host turns daily, and never again', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    await setSchedule(host.token, { schedule: 'weekly', weekday: 'wednesday' });

    await app!.runJobs(noonUtcOn('tuesday'));
    expect(provider.payouts()).toHaveLength(0);

    expect((await setSchedule(host.token, { schedule: 'daily' })).status).toBe(200);
    await app!.runJobs(noonUtcOn('tuesday'));
    expect(provider.payouts().map(sent => sent.body.reference)).toEqual([booking.id]);

    await app!.runJobs(noonUtcOn('wednesday'));
    await app!.runJobs(nextWeek(noonUtcOn('wednesday')));
    expect(provider.payouts()).toHaveLength(1);
    expect((await payoutsOf(host.token)).body).toHaveLength(1);
  });

  it('a payout kept before schedules existed is listed as a payout of its own, and settles by its webhook', async () => {
    await start();
    const host = await hostWithListing();
    const account = await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    await app!.runJobs();
    expect(provider.payouts()).toHaveLength(1);
    await app!.stop();
    app = undefined;

    // A database as it was before schedules: their migration is not applied, and the payout is as it was kept then, with its
    // provider's id on the payout itself.
    const scheduleVersion = MIGRATIONS.findIndex(migration => migration.includes('CREATE TABLE payout_schedules'));
    await withConnection(testDatabase.url, async database => {
      await database.run('DROP TABLE payout_schedules');
      await database.run('ALTER TABLE payouts ADD COLUMN provider_id TEXT UNIQUE');
      await database.run(
        'UPDATE payouts AS p SET provider_id = b.provider_id FROM payout_batches AS b WHERE b.id = p.batch_id',
      );
      await database.run('ALTER TABLE payouts DROP COLUMN batch_id');
      await database.run('DROP TABLE payout_batches');
      await database.run(
        'ALTER TABLE accounts DROP CONSTRAINT closed_account_keeps_no_credentials, DROP COLUMN closed_at, ALTER COLUMN email SET NOT NULL, ALTER COLUMN password_hash SET NOT NULL',
      );
      await database.run('UPDATE schema_version SET version = ? WHERE id = 1', [scheduleVersion]);
    });
    await start();

    expect((await payoutsOf(host.token)).body).toEqual([
      expect.objectContaining({ bookingIds: [booking.id], amount: booking.total - FEE, status: 'pending' }),
    ]);
    expect(provider.payouts()).toHaveLength(1);

    const paid = event('payout.paid', {
      id: 'po_1',
      account,
      amount: booking.total - FEE,
      reference: booking.id,
      status: 'paid',
    });
    expect((await deliver(paid)).status).toBe(200);
    expect((await payoutsOf(host.token)).body).toEqual([expect.objectContaining({ status: 'paid' })]);
  });

  it('a booking paid daily is not paid again when the host turns weekly, and a later one waits for the weekday', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const first = await paidBookingOn(host.listing, 0);
    await app!.runJobs(noonUtcOn('tuesday'));
    expect(provider.payouts().map(sent => sent.body.reference)).toEqual([first.id]);

    await setSchedule(host.token, { schedule: 'weekly', weekday: 'wednesday' });
    const second = await paidBookingOn(await listingIn(host.token), 0);
    await app!.runJobs(noonUtcOn('tuesday'));
    expect(provider.payouts()).toHaveLength(1);

    await app!.runJobs(noonUtcOn('wednesday'));
    expect(provider.payouts().map(sent => sent.body.reference)).toEqual([first.id, second.id]);
    const listed = (await payoutsOf(host.token)).body as { bookingIds: string[] }[];
    expect(listed.map(entry => entry.bookingIds)).toEqual([[second.id], [first.id]]);
  });

  it('a weekly payout the provider refuses waits for its weekday again, and nothing is sent on another day', async () => {
    await start();
    const host = await hostWithListing();
    await enable(host);
    const booking = await paidBookingOn(host.listing, 0);
    await setSchedule(host.token, { schedule: 'weekly', weekday: 'wednesday' });
    provider.refusedPayouts = 1;

    await app!.runJobs(noonUtcOn('wednesday'));
    expect(provider.payouts()).toHaveLength(1);
    expect((await payoutsOf(host.token)).body).toEqual([]);

    await app!.runJobs(noonUtcOn('thursday'));
    expect(provider.payouts()).toHaveLength(1);

    await app!.runJobs(nextWeek(noonUtcOn('wednesday')));
    expect(provider.payouts()).toHaveLength(2);
    expect(provider.payouts()[1].body.reference).toBe(booking.id);
    expect((await payoutsOf(host.token)).body).toHaveLength(1);
  });
});
