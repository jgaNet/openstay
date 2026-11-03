import { testDatabaseUrl } from '../testing/test-database';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { Application, createApplication } from '../app';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
type Body = any;
interface Signed {
  id: string;
  token: string;
}
interface RefundCall {
  readonly body: { payment: string; amount: number; reference: string };
  readonly key: string;
}
/**
 * The provider as a test double. It opens a payment for each idempotency key, and a refund for each key, as the provider
 * does. It accepts a refund while `refunds` is `ok`, and refuses it with a 400 while it is `refuse`; `calls` is every refund
 * it was asked.
 */
interface ProviderDouble {
  url: string;
  refunds: 'ok' | 'refuse';
  readonly calls: RefundCall[];
  close(): Promise<void>;
}

const PASSWORD = 'correct horse';
const SECRET = 'whsec_test';
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};
/** What a three-night stay of `description` comes to: three nights at the nightly price, and the cleaning fee. */
const TOTAL = 3 * 12000 + 2500;

const DAY_MS = 24 * 60 * 60 * 1000;
/** `YYYY-MM-DD` for the day `days` after today, in UTC. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

async function startProvider(): Promise<ProviderDouble> {
  const payments = new Map<string, unknown>();
  const refunded = new Map<string, unknown>();
  let nextPayment = 1;
  let nextRefund = 1;
  const double: ProviderDouble = {
    url: '',
    refunds: 'ok',
    calls: [],
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
  const server: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const body = JSON.parse(raw);
      const key = String(request.headers['idempotency-key']);
      if (request.url === '/payments') {
        if (!payments.has(key)) {
          const id = `pay_${nextPayment++}`;
          payments.set(key, {
            id,
            amount: body.amount,
            reference: body.reference,
            status: 'requires_payment',
            payUrl: `https://pay.provider.example/${id}`,
          });
        }
        response.writeHead(201, { 'content-type': 'application/json' });
        response.end(JSON.stringify(payments.get(key)));
        return;
      }
      double.calls.push({ body, key });
      if (double.refunds === 'refuse') {
        response.writeHead(400, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'the amount is more than what is left to refund' }));
        return;
      }
      if (!refunded.has(key)) {
        refunded.set(key, {
          id: `re_${nextRefund++}`,
          payment: body.payment,
          amount: body.amount,
          reference: body.reference,
          status: 'pending',
        });
      }
      response.writeHead(201, { 'content-type': 'application/json' });
      response.end(JSON.stringify(refunded.get(key)));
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
  JSON.stringify({ id: `evt_host_refund_${++eventCount}`, type, created: Math.floor(Date.now() / 1000), data });

describe('refunds a host asks for', () => {
  let app: Application;
  let provider: ProviderDouble;
  let host: Signed;
  let manager: Signed;
  let viewer: Signed;
  let traveller: Signed;
  let stranger: Signed;
  let organisation: string;

  beforeEach(async () => {
    provider = await startProvider();
    app = await createApplication({
      databaseUrl: await testDatabaseUrl(),
      jobsIntervalSeconds: 3600,
      paymentProviderUrl: provider.url,
      paymentProviderKey: 'sk_test_provider',
      paymentWebhookSecret: SECRET,
    });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    manager = await signIn('manager@example.com', ['host']);
    viewer = await signIn('viewer@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    stranger = await signIn('stranger@example.com', ['traveller']);
    organisation = (await send('POST', '/organisations', { name: 'Coastal Stays' }, host.token)).body.id;
    await send(
      'POST',
      `/organisations/${organisation}/members`,
      { email: 'manager@example.com', role: 'manager' },
      host.token,
    );
    await send(
      'POST',
      `/organisations/${organisation}/members`,
      { email: 'viewer@example.com', role: 'viewer' },
      host.token,
    );
  });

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

  /**
   * A booking of the traveller's, in the host's organisation, with the given policy and check-in in `checkInDays` days. Its
   * payment is made and, unless `paid` says `pending` or `never`, the provider says it succeeded.
   */
  async function booking(
    options: { policy?: string; checkInDays?: number; paid?: 'never' | 'pending' | 'succeeded' } = {},
  ): Promise<{ id: string; paymentId: string; total: number }> {
    const id = (
      await send('POST', '/listings', { ...description, cancellationPolicy: options.policy ?? 'moderate' }, host.token)
    ).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode: 'instant' }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    const moved = await send(
      'POST',
      `/listings/${id}/move-to-organisation`,
      { organisationId: organisation },
      host.token,
    );
    expect(moved.status).toBeLessThan(300);
    const checkIn = options.checkInDays ?? 10;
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
        expect(await deliver('payment.succeeded', { id: paymentId, fee: 300 })).toBe(204);
      }
    }
    return { id: bookingId, paymentId, total: (await read(bookingId)).total };
  }

  const refundAs = (id: string, token: string, amount: unknown, reason = 'Broken shower') =>
    send('POST', `/bookings/${id}/refunds`, { amount, reason }, token);
  const refundsAs = (id: string, token: string) => send('GET', `/bookings/${id}/refunds`, undefined, token);
  const cancelAs = (id: string, token: string) => send('POST', `/bookings/${id}/cancel`, undefined, token);
  /** A few milliseconds, so that two steps are not made in the same one: the refunds list is ordered by their times. */
  const tick = () => new Promise(resolve => setTimeout(resolve, 5));

  it('lets the host refund any amount of a paid booking with a reason, and keeps it owed until the provider takes it', async () => {
    const { id, paymentId } = await booking();
    const asked = await refundAs(id, host.token, 1000, 'Broken shower');
    expect(asked.status).toBe(201);
    const refundId: string = asked.body.id;

    expect((await refundsAs(id, host.token)).body).toEqual([
      { id: refundId, amount: 1000, reason: 'Broken shower', by: host.id, status: 'owed', at: expect.any(String) },
    ]);

    await app.runJobs();

    expect(provider.calls).toEqual([
      { body: { payment: paymentId, amount: 1000, reference: id }, key: `host-refund:${refundId}` },
    ]);
    expect((await refundsAs(id, host.token)).body[0]).toMatchObject({ id: refundId, status: 'pending' });
    expect(await read(id)).toMatchObject({ status: 'confirmed', payment: { status: 'paid', refunded: 0 } });

    expect(await deliver('refund.succeeded', { id: 're_1', payment: paymentId, amount: 1000, reference: id })).toBe(
      204,
    );
    expect((await refundsAs(id, host.token)).body[0]).toMatchObject({ id: refundId, status: 'refunded' });
    expect(await read(id)).toMatchObject({ status: 'confirmed', payment: { status: 'paid', refunded: 1000 } });

    // Refunded: nothing more is asked, and the booking stays confirmed.
    await app.runJobs();
    expect(provider.calls).toHaveLength(1);
  });

  it('lets a manager of the organisation refund, and a booking whatever its status, even a cancelled one', async () => {
    const { id } = await booking({ policy: 'strict', checkInDays: 3 });
    // Strict, three days before check-in: nothing of the host's lines comes back to the traveller.
    expect((await cancelAs(id, traveller.token)).body.refund).toEqual({ amount: 0, status: 'owed' });

    await tick();
    const asked = await refundAs(id, manager.token, TOTAL);

    expect(asked.status).toBe(201);
    // The cancellation came first, so its refund is listed first.
    expect((await refundsAs(id, manager.token)).body).toEqual([
      { id: `${id}:cancellation`, amount: 0, reason: null, by: null, status: 'owed', at: expect.any(String) },
      {
        id: asked.body.id,
        amount: TOTAL,
        reason: 'Broken shower',
        by: manager.id,
        status: 'owed',
        at: expect.any(String),
      },
    ]);
  });

  it('refuses a refund by the traveller or a viewer, and tells a stranger there is no such booking', async () => {
    const { id } = await booking();

    expect((await refundAs(id, traveller.token, 1000)).status).toBe(403);
    expect((await refundAs(id, viewer.token, 1000)).status).toBe(403);
    expect((await refundAs(id, stranger.token, 1000)).status).toBe(404);
    expect((await refundAs(id, host.token, 1000)).status).toBe(201);
  });

  it('refuses a refund with no sign-in, and a booking that does not exist', async () => {
    const { id } = await booking();

    expect((await send('POST', `/bookings/${id}/refunds`, { amount: 1000, reason: 'x' })).status).toBe(401);
    expect((await send('GET', `/bookings/${id}/refunds`)).status).toBe(401);
    expect((await refundAs('no-such-booking', host.token, 1000)).status).toBe(404);
  });

  it('refuses an amount that is not a whole number of cents of at least 1, and a reason not of 1 to 200 characters', async () => {
    const { id } = await booking();

    for (const amount of [0, -5, 1.5, '1000', null, undefined]) {
      expect((await refundAs(id, host.token, amount)).status).toBe(400);
    }
    for (const reason of ['', 42, 'x'.repeat(201)]) {
      expect((await refundAs(id, host.token, 1000, reason as string)).status).toBe(400);
    }
    expect((await send('POST', `/bookings/${id}/refunds`, { amount: 1000 }, host.token)).status).toBe(400);
    // The bounds themselves are accepted: one cent, and a reason of 200 characters.
    expect((await refundAs(id, host.token, 1, 'x'.repeat(200))).status).toBe(201);
    expect((await refundsAs(id, host.token)).body).toHaveLength(1);
  });

  it('refuses a refund of a booking that was never paid', async () => {
    const { id } = await booking({ paid: 'never' });

    expect((await refundAs(id, host.token, 1000)).status).toBe(409);
    expect((await refundsAs(id, host.token)).body).toEqual([]);
  });

  it('refuses a refund that would make the refunds of a booking more than what was paid', async () => {
    const { id } = await booking();

    expect((await refundAs(id, host.token, TOTAL)).status).toBe(201);
    expect((await refundAs(id, host.token, 1)).status).toBe(409);
    expect((await refundsAs(id, host.token)).body).toHaveLength(1);
  });

  it('refuses the second of two refunds made at the same moment when both together would be more than was paid', async () => {
    const { id } = await booking();

    const [first, second] = await Promise.all([refundAs(id, host.token, TOTAL), refundAs(id, manager.token, TOTAL)]);

    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expect((await refundsAs(id, host.token)).body).toHaveLength(1);
  });

  it('counts a traveller cancellation refund against what was paid, so the host refunds only what is left', async () => {
    // Moderate, two days before check-in: half of the host's lines come back to the traveller, 19250 cents.
    const { id } = await booking({ policy: 'moderate', checkInDays: 2 });
    expect((await cancelAs(id, traveller.token)).body.refund).toEqual({ amount: 19250, status: 'owed' });

    expect((await refundAs(id, host.token, 19251)).status).toBe(409);
    expect((await refundAs(id, host.token, 19250)).status).toBe(201);
    expect((await refundAs(id, host.token, 1)).status).toBe(409);
  });

  it('caps a cancellation refund at what a host already refunded, and sends both refunds to the provider', async () => {
    const { id, paymentId } = await booking();
    const asked = await refundAs(id, host.token, 10000);
    expect(asked.status).toBe(201);
    await tick();

    // The host cancels: the cancellation owes the total less the 10000 already refunded.
    const cancelled = await cancelAs(id, host.token);
    expect(cancelled.body.refund).toEqual({ amount: TOTAL - 10000, status: 'owed' });
    expect((await refundsAs(id, host.token)).body).toEqual([
      {
        id: asked.body.id,
        amount: 10000,
        reason: 'Broken shower',
        by: host.id,
        status: 'owed',
        at: expect.any(String),
      },
      {
        id: `${id}:cancellation`,
        amount: TOTAL - 10000,
        reason: null,
        by: null,
        status: 'owed',
        at: expect.any(String),
      },
    ]);

    await app.runJobs();

    expect(provider.calls.map(call => [call.body.payment, call.body.amount, call.key])).toEqual([
      [paymentId, TOTAL - 10000, `refund:${paymentId}`],
      [paymentId, 10000, `host-refund:${asked.body.id}`],
    ]);
    expect(
      await deliver('refund.succeeded', { id: 're_1', payment: paymentId, amount: TOTAL - 10000, reference: id }),
    ).toBe(204);
    expect(await deliver('refund.succeeded', { id: 're_2', payment: paymentId, amount: 10000, reference: id })).toBe(
      204,
    );
    expect(await read(id)).toMatchObject({ status: 'cancelled', payment: { status: 'paid', refunded: TOTAL } });
    expect((await refundsAs(id, traveller.token)).body.map((refund: Body) => refund.status)).toEqual([
      'refunded',
      'refunded',
    ]);
  });

  it('asks again on each run while the provider refuses, and stops once it accepts', async () => {
    const { id, paymentId } = await booking();
    const asked = await refundAs(id, host.token, 1000);

    provider.refunds = 'refuse';
    await app.runJobs();
    await app.runJobs();
    expect(provider.calls).toHaveLength(2);
    expect((await refundsAs(id, host.token)).body[0]).toMatchObject({ id: asked.body.id, status: 'owed' });

    provider.refunds = 'ok';
    await app.runJobs();
    expect(provider.calls.map(call => call.key)).toEqual([
      `host-refund:${asked.body.id}`,
      `host-refund:${asked.body.id}`,
      `host-refund:${asked.body.id}`,
    ]);
    expect(provider.calls[2].body.payment).toBe(paymentId);
    expect((await refundsAs(id, host.token)).body[0]).toMatchObject({ status: 'pending' });
  });

  it('owes a host refund again when it fails, asks with a key of its own, and reads refunded only when the provider says so', async () => {
    const { id, paymentId } = await booking();
    const asked = await refundAs(id, host.token, 1000);
    await app.runJobs();
    expect(await deliver('refund.failed', { id: 're_1', payment: paymentId, amount: 1000, reference: id })).toBe(204);
    expect((await refundsAs(id, host.token)).body[0]).toMatchObject({ status: 'owed' });

    await app.runJobs();

    expect(provider.calls.map(call => call.key)).toEqual([
      `host-refund:${asked.body.id}`,
      `host-refund:${asked.body.id}:1`,
    ]);
    expect((await refundsAs(id, host.token)).body[0]).toMatchObject({ status: 'pending' });

    expect(await deliver('refund.succeeded', { id: 're_2', payment: paymentId, amount: 1000, reference: id })).toBe(
      204,
    );
    expect((await refundsAs(id, host.token)).body[0]).toMatchObject({ status: 'refunded' });
  });

  it('lists the refunds oldest first to the traveller, the host, a manager and a viewer, and to nobody else', async () => {
    const { id } = await booking();
    const first = await refundAs(id, host.token, 1000, 'Broken shower');
    const second = await refundAs(id, manager.token, 2000, 'A day lost to a storm');

    const expected = [
      { id: first.body.id, amount: 1000, reason: 'Broken shower', by: host.id, status: 'owed', at: expect.any(String) },
      {
        id: second.body.id,
        amount: 2000,
        reason: 'A day lost to a storm',
        by: manager.id,
        status: 'owed',
        at: expect.any(String),
      },
    ];
    for (const token of [traveller.token, host.token, manager.token, viewer.token]) {
      expect((await refundsAs(id, token)).body).toEqual(expected);
    }
    expect((await refundsAs(id, stranger.token)).status).toBe(404);
  });

  it('shows the refunds of the booking in its payment as the provider has refunded them, of either kind', async () => {
    const { id, paymentId } = await booking();
    await refundAs(id, host.token, 1000);
    await app.runJobs();
    expect(await deliver('refund.succeeded', { id: 're_1', payment: paymentId, amount: 1000, reference: id })).toBe(
      204,
    );

    expect(await read(id)).toMatchObject({ payment: { status: 'paid', amount: TOTAL, refunded: 1000 } });
  });
});
