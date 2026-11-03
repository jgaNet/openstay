import { testDatabaseUrl } from '../testing/test-database';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { Application, createApplication } from '../app';
import { checkInBegun } from './payout-job';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
type Body = any;
interface Signed {
  id: string;
  token: string;
}
interface Call {
  readonly body: Body;
  readonly key: string;
}
/**
 * The provider as a test double. It opens an account, a payment, a refund or a payout for each idempotency key, as the
 * provider does, and gives the same one back for a key it has answered. `payouts` and `refunds` are `ok`, or `refuse` to
 * answer 400. `calls` are the refunds and payouts it was asked, in order.
 */
interface ProviderDouble {
  url: string;
  payouts: 'ok' | 'refuse';
  refunds: 'ok' | 'refuse';
  readonly refundCalls: Call[];
  readonly payoutCalls: Call[];
  close(): Promise<void>;
}

const PASSWORD = 'correct horse';
const SECRET = 'whsec_test';
const FEE = 300;
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** `YYYY-MM-DD` for the day `days` after today, in UTC. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

async function startProvider(): Promise<ProviderDouble> {
  const byKey = new Map<string, Body>();
  // Each kind of thing the provider opens counts its own ids from 1: acct_1, pay_1, re_1, po_1.
  const counts = { acct: 0, pay: 0, re: 0, po: 0 };
  const next = (kind: keyof typeof counts): string => `${kind}_${++counts[kind]}`;
  const double: ProviderDouble = {
    url: '',
    payouts: 'ok',
    refunds: 'ok',
    refundCalls: [],
    payoutCalls: [],
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
  const server: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const body = JSON.parse(raw);
      const key = String(request.headers['idempotency-key']);
      const answer = (status: number, json: unknown) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(json));
      };
      const opening = (prefix: string, make: () => Body): Body => {
        if (!byKey.has(`${prefix}:${key}`)) {
          byKey.set(`${prefix}:${key}`, make());
        }
        return byKey.get(`${prefix}:${key}`);
      };
      if (request.url === '/accounts') {
        return answer(
          201,
          opening('account', () => {
            const id = next('acct');
            return { id, status: 'pending', onboardingUrl: `https://onboarding.provider.example/${id}` };
          }),
        );
      }
      if (request.url === '/payments') {
        return answer(
          201,
          opening('payment', () => {
            const id = next('pay');
            return { id, status: 'requires_payment', payUrl: `https://pay.provider.example/${id}` };
          }),
        );
      }
      if (request.url === '/refunds') {
        double.refundCalls.push({ body, key });
        if (double.refunds === 'refuse') {
          return answer(400, { error: 'refused' });
        }
        return answer(
          201,
          opening('refund', () => ({ id: next('re'), status: 'pending' })),
        );
      }
      if (request.url === '/payouts') {
        double.payoutCalls.push({ body, key });
        if (double.payouts === 'refuse') {
          return answer(400, { error: 'the account is not enabled' });
        }
        return answer(
          201,
          opening('payout', () => ({
            id: next('po'),
            account: body.account,
            amount: body.amount,
            reference: body.reference,
            status: 'pending',
          })),
        );
      }
      answer(404, { error: 'no such route' });
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('the provider double has no port');
  }
  double.url = `http://127.0.0.1:${address.port}`;
  return double;
}

/** The headers that sign `body` as the provider does. */
function signed(body: string): Record<string, string> {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', SECRET).update(`${timestamp}.${body}`).digest('hex');
  return { 'content-type': 'application/json', 'provider-signature': `t=${timestamp},v1=${signature}` };
}

let eventCount = 0;
const event = (type: string, data: unknown): string =>
  JSON.stringify({ id: `evt_payout_${++eventCount}`, type, created: Math.floor(Date.now() / 1000), data });

const pastTheDeadline = () => new Promise(resolve => setTimeout(resolve, 1100));

describe('payouts to hosts, through the provider', () => {
  let app: Application;
  let provider: ProviderDouble;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;

  /** The app, the provider and the accounts of the test: the host's payout account is opened, and pending. */
  async function setUp(overrides: { paymentTtlSeconds?: number } = {}): Promise<void> {
    provider = await startProvider();
    app = await createApplication({
      databaseUrl: await testDatabaseUrl(),
      jobsIntervalSeconds: 3600,
      paymentProviderUrl: provider.url,
      paymentProviderKey: 'sk_test_provider',
      paymentWebhookSecret: SECRET,
      ...overrides,
    });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other-host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    expect((await send('POST', '/hosts/me/payout-account', undefined, host.token)).status).toBe(201);
  }

  beforeEach(() => setUp());

  afterEach(async () => {
    await app.stop();
    await provider.close();
  });

  async function send(method: string, path: string, body?: unknown, token?: string) {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app.address}/${app.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? (JSON.parse(text) as Body) : undefined };
  }

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  const read = async (id: string): Promise<Body> =>
    (await send('GET', `/bookings/${id}`, undefined, traveller.token)).body;

  /** A webhook, signed, with `type` and `data`: answers its status. */
  async function deliver(type: string, data: unknown): Promise<number> {
    const body = event(type, data);
    const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: signed(body),
      body,
    });
    return response.status;
  }

  /** The host's payout account is enabled, as the provider says by a webhook. */
  const enable = (account = 'acct_1') => deliver('account.updated', { id: account, status: 'enabled' });

  /**
   * An instant booking of the traveller's at `host`'s listing, with check-in in `checkInDays` days. `paid` says how far its
   * payment got: `never` makes none, `pending` makes one the provider has not said anything about, `succeeded` has the
   * provider say it went through, with a fee of `FEE`.
   */
  async function booking(
    options: { checkInDays?: number; policy?: string; paid?: 'never' | 'pending' | 'succeeded'; by?: Signed } = {},
  ): Promise<{ id: string; paymentId: string; total: number }> {
    const owner = options.by ?? host;
    const id = (
      await send('POST', '/listings', { ...description, cancellationPolicy: options.policy ?? 'moderate' }, owner.token)
    ).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode: 'instant' }, owner.token);
    await send('POST', `/listings/${id}/publish`, undefined, owner.token);
    const checkIn = options.checkInDays ?? 0;
    const quote = await send(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(checkIn), checkOut: dayFromToday(checkIn + 3), guests: 1 },
      traveller.token,
    );
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
    expect(booked.status).toBe(201);
    const bookingId: string = booked.body.id;
    const paidState = options.paid ?? 'succeeded';
    let paymentId = '';
    if (paidState !== 'never') {
      const paid = await send('POST', `/bookings/${bookingId}/pay`, undefined, traveller.token);
      expect(paid.status).toBe(201);
      paymentId = paid.body.paymentId;
      if (paidState === 'succeeded') {
        expect(await deliver('payment.succeeded', { id: paymentId, fee: FEE })).toBe(204);
      }
    }
    return { id: bookingId, paymentId, total: (await read(bookingId)).total };
  }

  const cancelAs = (id: string, token: string) => send('POST', `/bookings/${id}/cancel`, undefined, token);
  const payoutsOf = async (token: string): Promise<Body> =>
    (await send('GET', '/hosts/me/payouts', undefined, token)).body;

  it('pays the host the total less the fee once the check-in day has begun, and reads pending until the provider says paid', async () => {
    await enable();
    const { id, total } = await booking();

    await app.runJobs();

    expect(provider.payoutCalls).toEqual([
      { body: { account: 'acct_1', amount: total - FEE, reference: id }, key: `payout:${id}` },
    ]);
    const [payout] = await payoutsOf(host.token);
    expect(payout).toEqual({
      id: 'po_1',
      reference: id,
      bookingIds: [id],
      amount: total - FEE,
      status: 'pending',
      at: expect.any(String),
    });

    expect(await deliver('payout.paid', { id: 'po_1', amount: total - FEE, status: 'paid' })).toBe(204);
    expect((await payoutsOf(host.token))[0]).toMatchObject({ id: 'po_1', status: 'paid' });
  });

  it('pays nothing before the check-in day has begun', async () => {
    await enable();
    await booking({ checkInDays: 2 });

    await app.runJobs();

    expect(provider.payoutCalls).toEqual([]);
    expect(await payoutsOf(host.token)).toEqual([]);
  });

  it('pays a host once their payout account is enabled, not before', async () => {
    const { id } = await booking();

    await app.runJobs();
    expect(provider.payoutCalls).toEqual([]);

    expect(await enable()).toBe(204);
    await app.runJobs();
    expect(provider.payoutCalls.map(call => call.body.reference)).toEqual([id]);
  });

  it('pays nothing for a booking that was never paid', async () => {
    await enable();
    await booking({ paid: 'never' });

    await app.runJobs();

    expect(provider.payoutCalls).toEqual([]);
  });

  it('never pays a booking twice, however many runs there are', async () => {
    await enable();
    await booking();

    await app.runJobs();
    await app.runJobs();
    await app.runJobs();

    expect(provider.payoutCalls).toHaveLength(1);
    expect(await payoutsOf(host.token)).toHaveLength(1);
  });

  it('holds a booking while its refund is pending, and pays what is left once the refund succeeds', async () => {
    await enable();
    const { id, total } = await booking();
    expect(
      (await send('POST', `/bookings/${id}/refunds`, { amount: 10000, reason: 'a broken lamp' }, host.token)).status,
    ).toBe(201);

    await app.runJobs();
    expect(provider.refundCalls.map(call => call.body.amount)).toEqual([10000]);
    expect(provider.payoutCalls).toEqual([]);

    expect(await deliver('refund.succeeded', { id: 're_1', payment: 'pay_1', amount: 10000, reference: id })).toBe(204);
    await app.runJobs();
    expect(provider.payoutCalls).toEqual([
      { body: { account: 'acct_1', amount: total - FEE - 10000, reference: id }, key: `payout:${id}` },
    ]);
  });

  it('pays the total less the fee after a cancellation that refunds nothing', async () => {
    await enable();
    // Moderate, on the day of check-in: nothing of the host's lines comes back.
    const { id, total } = await booking();
    expect((await cancelAs(id, traveller.token)).body.refund).toEqual({ amount: 0, status: 'owed' });

    await app.runJobs();

    expect(provider.payoutCalls.map(call => call.body)).toEqual([
      { account: 'acct_1', amount: total - FEE, reference: id },
    ]);
  });

  it('pays nothing for a booking the host cancelled, its whole total being refunded', async () => {
    await enable();
    const { id, paymentId, total } = await booking();
    await cancelAs(id, host.token);

    await app.runJobs();
    expect(provider.refundCalls.map(call => call.body)).toEqual([{ payment: paymentId, amount: total, reference: id }]);
    expect(await deliver('refund.succeeded', { id: 're_1', payment: paymentId, amount: total, reference: id })).toBe(
      204,
    );

    await app.runJobs();
    expect(provider.payoutCalls).toEqual([]);
  });

  it('asks again with the same key while the provider refuses, and pays once it accepts', async () => {
    await enable();
    const { id, total } = await booking();

    provider.payouts = 'refuse';
    await app.runJobs();
    await app.runJobs();
    expect(provider.payoutCalls).toHaveLength(2);
    expect(await payoutsOf(host.token)).toEqual([]);

    provider.payouts = 'ok';
    await app.runJobs();
    expect(provider.payoutCalls.map(call => call.key)).toEqual([`payout:${id}`, `payout:${id}`, `payout:${id}`]);
    expect(await payoutsOf(host.token)).toEqual([expect.objectContaining({ bookingIds: [id], amount: total - FEE })]);
  });

  it('owes a payout again when it fails, asks with a key of its own, and reads paid only when the provider says so', async () => {
    await enable();
    const { id, total } = await booking();
    await app.runJobs();
    expect(await deliver('payout.failed', { id: 'po_1', amount: 0, status: 'failed' })).toBe(204);
    expect(await payoutsOf(host.token)).toEqual([
      { id: 'po_1', reference: id, bookingIds: [id], amount: total - FEE, status: 'failed', at: expect.any(String) },
    ]);

    await app.runJobs();
    expect(provider.payoutCalls.map(call => call.key)).toEqual([`payout:${id}`, `payout:${id}:1`]);
    expect((await payoutsOf(host.token)).map((payout: Body) => [payout.id, payout.status])).toEqual([
      ['po_2', 'pending'],
      ['po_1', 'failed'],
    ]);

    expect(await deliver('payout.paid', { id: 'po_2', status: 'paid' })).toBe(204);
    // Paid is final: a failure for the same payout afterwards changes nothing, and nothing is asked again.
    expect(await deliver('payout.failed', { id: 'po_2', status: 'failed' })).toBe(204);
    await app.runJobs();
    expect(provider.payoutCalls).toHaveLength(2);
    expect((await payoutsOf(host.token))[0]).toMatchObject({ id: 'po_2', status: 'paid' });
  });

  it('never reads a failed payout and its replacement both paid, however the provider orders its events', async () => {
    await enable();
    const { total } = await booking();
    await app.runJobs();
    await deliver('payout.failed', { id: 'po_1', status: 'failed' });
    await app.runJobs();

    // The provider says the replacement is paid, then (late, out of order) that the failed one is paid too.
    expect(await deliver('payout.paid', { id: 'po_2', status: 'paid' })).toBe(204);
    expect(await deliver('payout.paid', { id: 'po_1', status: 'paid' })).toBe(204);

    const listed = await payoutsOf(host.token);
    expect(listed.map((payout: Body) => [payout.id, payout.status])).toEqual([
      ['po_2', 'paid'],
      ['po_1', 'failed'],
    ]);
    expect(listed.filter((payout: Body) => payout.status === 'paid').map((payout: Body) => payout.amount)).toEqual([
      total - FEE,
    ]);
    // A booking with a payout paid is never asked for again.
    await app.runJobs();
    expect(provider.payoutCalls).toHaveLength(2);
  });

  it('pays nothing while the payout account is disabled, and pays what is due once the provider enables it again', async () => {
    await enable();
    expect(await deliver('account.updated', { id: 'acct_1', status: 'disabled' })).toBe(204);
    const { id, total } = await booking();

    await app.runJobs();
    expect(provider.payoutCalls).toEqual([]);
    expect(await payoutsOf(host.token)).toEqual([]);

    expect(await enable()).toBe(204);
    await app.runJobs();
    expect(provider.payoutCalls).toEqual([
      { body: { account: 'acct_1', amount: total - FEE, reference: id }, key: `payout:${id}` },
    ]);
  });

  it('holds a failed payout’s replacement while the account is disabled, and asks for it once enabled again', async () => {
    await enable();
    const { id, total } = await booking();
    await app.runJobs();
    await deliver('payout.failed', { id: 'po_1', status: 'failed' });
    expect(await deliver('account.updated', { id: 'acct_1', status: 'disabled' })).toBe(204);

    await app.runJobs();
    expect(provider.payoutCalls).toHaveLength(1);

    await enable();
    await app.runJobs();
    expect(provider.payoutCalls.map(call => [call.key, call.body.amount])).toEqual([
      [`payout:${id}`, total - FEE],
      [`payout:${id}:1`, total - FEE],
    ]);
  });

  it('refuses a payout event that names no payout', async () => {
    expect(await deliver('payout.paid', {})).toBe(400);
  });

  it('lists the host’s payouts, the most recent first', async () => {
    await enable();
    const first = await booking();
    const second = await booking();

    await app.runJobs();

    const listed = await payoutsOf(host.token);
    expect(listed.map((payout: Body) => payout.bookingIds)).toEqual([[second.id], [first.id]]);
    expect(listed.map((payout: Body) => payout.amount)).toEqual([second.total - FEE, first.total - FEE]);
  });

  it('shows a host only their own payouts, to their host alone', async () => {
    await enable();
    await booking();
    await app.runJobs();

    expect(await payoutsOf(otherHost.token)).toEqual([]);
    expect(await payoutsOf(host.token)).toHaveLength(1);
  });

  it('answers 401 to a stranger and 403 to a traveller who lists payouts', async () => {
    expect((await send('GET', '/hosts/me/payouts')).status).toBe(401);
    expect((await send('GET', '/hosts/me/payouts', undefined, traveller.token)).status).toBe(403);
  });

  it('never pays a lapsed booking, and refunds in full the payment it had made late', async () => {
    await app.stop();
    await provider.close();
    await setUp({ paymentTtlSeconds: 1 });
    await enable();
    const { id, paymentId, total } = await booking({ paid: 'pending' });

    await pastTheDeadline();
    await app.runJobs();
    expect((await read(id)).status).toBe('lapsed');

    expect(await deliver('payment.succeeded', { id: paymentId, fee: FEE })).toBe(204);
    await app.runJobs();

    expect(provider.refundCalls.map(call => call.body.amount)).toEqual([total]);
    expect(provider.payoutCalls).toEqual([]);
  });
  describe('weekly payouts, and the schedule a host sets', () => {
    const WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
    /** Today's weekday in UTC, and tomorrow's: a weekly schedule on one pays today, on the other not. */
    const todayIndex = () => (new Date().getUTCDay() + 6) % 7;
    const today = () => WEEK[todayIndex()];
    const tomorrow = () => WEEK[(todayIndex() + 1) % 7];
    const setSchedule = (body: unknown, token = host.token) => send('PUT', '/hosts/me/payout-schedule', body, token);
    const weekly = (weekday: string) => ({ schedule: 'weekly', weekday });

    it('reads daily, with no weekday, until a host sets a schedule', async () => {
      expect(await send('GET', '/hosts/me/payout-schedule', undefined, host.token)).toEqual({
        status: 200,
        body: { schedule: 'daily', weekday: null },
      });
    });

    it('keeps the schedule a host sets, and refuses one that is not a schedule', async () => {
      expect(await setSchedule(weekly('monday'))).toEqual({ status: 200, body: weekly('monday') });
      expect((await send('GET', '/hosts/me/payout-schedule', undefined, host.token)).body).toEqual(weekly('monday'));
      expect(await setSchedule({ schedule: 'daily' })).toEqual({
        status: 200,
        body: { schedule: 'daily', weekday: null },
      });

      for (const body of [
        undefined,
        { schedule: 'monthly' },
        { schedule: 'weekly' },
        { schedule: 'weekly', weekday: 'funday' },
        { schedule: 'weekly', weekday: 'Monday' },
        { schedule: 'daily', weekday: 'monday' },
      ]) {
        expect((await setSchedule(body)).status).toBe(400);
      }
      expect((await send('GET', '/hosts/me/payout-schedule', undefined, host.token)).body).toEqual({
        schedule: 'daily',
        weekday: null,
      });
    });

    it('answers 401 to a stranger and 403 to a traveller about the schedule', async () => {
      expect((await send('GET', '/hosts/me/payout-schedule')).status).toBe(401);
      expect((await send('PUT', '/hosts/me/payout-schedule', { schedule: 'daily' })).status).toBe(401);
      expect((await send('GET', '/hosts/me/payout-schedule', undefined, traveller.token)).status).toBe(403);
      expect((await setSchedule({ schedule: 'daily' }, traveller.token)).status).toBe(403);
    });

    it('pays a weekly host everything due in one payout, on its weekday, under a reference of its own', async () => {
      await enable();
      expect((await setSchedule(weekly(today()))).status).toBe(200);
      const first = await booking();
      const second = await booking();

      await app.runJobs();

      expect(provider.payoutCalls).toHaveLength(1);
      const [call] = provider.payoutCalls;
      expect(call.body).toEqual({
        account: 'acct_1',
        amount: first.total - FEE + (second.total - FEE),
        reference: expect.any(String),
      });
      expect([first.id, second.id]).not.toContain(call.body.reference);
      expect(call.key).toBe(`payout:${call.body.reference}`);
      expect(await payoutsOf(host.token)).toEqual([
        {
          id: 'po_1',
          reference: call.body.reference,
          bookingIds: [first.id, second.id],
          amount: call.body.amount,
          status: 'pending',
          at: expect.any(String),
        },
      ]);

      // Paid once: the batch's bookings are not due again, on the same day or the next.
      await app.runJobs();
      expect(provider.payoutCalls).toHaveLength(1);
    });

    it('pays nothing to a weekly host on the other days, and pays a booking on its weekday under its own id', async () => {
      await enable();
      await setSchedule(weekly(tomorrow()));
      const { id, total } = await booking();

      await app.runJobs();
      expect(provider.payoutCalls).toEqual([]);
      expect(await payoutsOf(host.token)).toEqual([]);

      await setSchedule(weekly(today()));
      await app.runJobs();
      expect(provider.payoutCalls).toEqual([
        { body: { account: 'acct_1', amount: total - FEE, reference: id }, key: `payout:${id}` },
      ]);
    });

    it('never pays a booking twice across a change of schedule, and misses none', async () => {
      await enable();
      const paidDaily = await booking();
      await app.runJobs();

      await setSchedule(weekly(today()));
      const waiting = await booking();
      await app.runJobs();
      await app.runJobs();
      expect(provider.payoutCalls.map(call => call.body.reference)).toEqual([paidDaily.id, waiting.id]);

      // Back to daily: nothing is owed again, and what comes due is paid as it falls due.
      await setSchedule({ schedule: 'daily' });
      const later = await booking();
      await app.runJobs();
      expect(provider.payoutCalls.map(call => call.body.reference)).toEqual([paidDaily.id, waiting.id, later.id]);
    });

    it('holds what is due for a weekly host until its weekday, when it is changed to weekly, and then pays it', async () => {
      await enable();
      await setSchedule(weekly(tomorrow()));
      const { id, total } = await booking();
      await app.runJobs();
      expect(provider.payoutCalls).toEqual([]);

      await setSchedule({ schedule: 'daily' });
      await app.runJobs();
      expect(provider.payoutCalls).toEqual([
        { body: { account: 'acct_1', amount: total - FEE, reference: id }, key: `payout:${id}` },
      ]);
    });

    it('asks a weekly payout again with the same key until the provider answers, and pays its bookings once', async () => {
      await enable();
      await setSchedule(weekly(today()));
      const first = await booking();
      const second = await booking();

      provider.payouts = 'refuse';
      await app.runJobs();
      await app.runJobs();
      expect(provider.payoutCalls).toHaveLength(2);
      expect(new Set(provider.payoutCalls.map(call => call.key)).size).toBe(1);
      expect(new Set(provider.payoutCalls.map(call => call.body.reference)).size).toBe(1);
      expect(await payoutsOf(host.token)).toEqual([]);

      provider.payouts = 'ok';
      await app.runJobs();
      await app.runJobs();
      expect(provider.payoutCalls).toHaveLength(3);
      expect(new Set(provider.payoutCalls.map(call => call.key)).size).toBe(1);
      const listed = await payoutsOf(host.token);
      expect(listed).toHaveLength(1);
      expect(listed[0]).toMatchObject({ id: 'po_1', status: 'pending', bookingIds: [first.id, second.id] });
    });

    it('owes a weekly payout again when it fails, in a payout of its own for the same bookings', async () => {
      await enable();
      await setSchedule(weekly(today()));
      const first = await booking();
      const second = await booking();
      await app.runJobs();

      expect(await deliver('payout.failed', { id: 'po_1', status: 'failed' })).toBe(204);
      await app.runJobs();

      expect(provider.payoutCalls).toHaveLength(2);
      const [original, retry] = provider.payoutCalls;
      expect(retry.body.amount).toBe(original.body.amount);
      expect(retry.body.reference).not.toBe(original.body.reference);
      expect(retry.key).toBe(`payout:${retry.body.reference}`);
      expect(
        (await payoutsOf(host.token)).map((payout: Body) => [payout.id, payout.status, payout.bookingIds]),
      ).toEqual([
        ['po_2', 'pending', [first.id, second.id]],
        ['po_1', 'failed', [first.id, second.id]],
      ]);
    });

    it('shows a paid weekly payout in the statement, under its reference, for the sum it paid', async () => {
      await enable();
      await setSchedule(weekly(today()));
      const first = await booking();
      const second = await booking();
      await app.runJobs();
      const reference = provider.payoutCalls[0].body.reference;
      expect(await deliver('payout.paid', { id: 'po_1', status: 'paid' })).toBe(204);

      const statement = await send(
        'GET',
        `/hosts/me/statement?from=${dayFromToday(-1)}&to=${dayFromToday(2)}`,
        undefined,
        host.token,
      );
      expect(statement.status).toBe(200);
      expect(statement.body.lines).toContainEqual(
        expect.objectContaining({
          type: 'payout',
          bookingId: reference,
          amount: -(first.total - FEE + (second.total - FEE)),
        }),
      );
    });

    it('asks a kept payout again for what is due then: a refund that settles meanwhile lowers it, and one pending holds it', async () => {
      await enable();
      const { id, paymentId, total } = await booking();
      provider.payouts = 'refuse';
      await app.runJobs();
      expect(
        (await send('POST', `/bookings/${id}/refunds`, { amount: 10000, reason: 'a broken lamp' }, host.token)).status,
      ).toBe(201);

      await app.runJobs();
      expect(provider.payoutCalls).toHaveLength(1);

      expect(await deliver('refund.succeeded', { id: 're_1', payment: paymentId, amount: 10000, reference: id })).toBe(
        204,
      );
      provider.payouts = 'ok';
      await app.runJobs();
      expect(provider.payoutCalls.map(call => call.key)).toEqual([`payout:${id}`, `payout:${id}`]);
      expect(provider.payoutCalls[1].body).toEqual({ account: 'acct_1', amount: total - FEE - 10000, reference: id });
      expect(await payoutsOf(host.token)).toEqual([
        expect.objectContaining({ bookingIds: [id], amount: total - FEE - 10000 }),
      ]);
    });

    it('does not ask a kept payout while a dispute of its booking is open, and asks it once the dispute is won', async () => {
      await enable();
      const { id, paymentId, total } = await booking();
      provider.payouts = 'refuse';
      await app.runJobs();

      expect(await deliver('dispute.created', { id: 'dp_1', payment: paymentId, amount: total })).toBe(204);
      provider.payouts = 'ok';
      await app.runJobs();
      expect(provider.payoutCalls).toHaveLength(1);

      expect(await deliver('dispute.closed', { id: 'dp_1', payment: paymentId, amount: total, outcome: 'won' })).toBe(
        204,
      );
      await app.runJobs();
      expect(provider.payoutCalls.map(call => call.key)).toEqual([`payout:${id}`, `payout:${id}`]);
      expect(provider.payoutCalls[1].body.amount).toBe(total - FEE);
    });
  });
});

describe('the day a check-in begins, in UTC', () => {
  it('has begun on its own day, at its first moment in UTC, and not the day before', () => {
    expect(checkInBegun('2026-11-02', new Date('2026-11-02T00:00:00.000Z'))).toBe(true);
    expect(checkInBegun('2026-11-02', new Date('2026-11-01T23:59:59.999Z'))).toBe(false);
    expect(checkInBegun('2026-11-02', new Date('2026-11-03T12:00:00.000Z'))).toBe(true);
  });
});
