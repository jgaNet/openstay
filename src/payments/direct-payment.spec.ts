import { testDatabaseUrl } from '../testing/test-database';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { Application, createApplication } from '../app';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
type Body = any;
interface Signed {
  id: string;
  email: string;
  token: string;
}
interface Call {
  readonly body: Body;
  readonly key: string;
}
/**
 * The provider as a test double, as the payouts test has it: it opens an account, a payment, a refund or a payout for each
 * idempotency key. `calls` of the refunds and the payouts are what it was asked, in order.
 */
interface ProviderDouble {
  url: string;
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
  const counts = { acct: 0, pay: 0, re: 0, po: 0 };
  const next = (kind: keyof typeof counts): string => `${kind}_${++counts[kind]}`;
  const double: ProviderDouble = {
    url: '',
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
        return answer(
          201,
          opening('refund', () => ({ id: next('re'), status: 'pending' })),
        );
      }
      if (request.url === '/payouts') {
        double.payoutCalls.push({ body, key });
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
  JSON.stringify({ id: `evt_direct_${++eventCount}`, type, created: Math.floor(Date.now() / 1000), data });

const pastTheDeadline = () => new Promise(resolve => setTimeout(resolve, 1100));

describe('a payment declared paid by its host', () => {
  let app: Application;
  let provider: ProviderDouble;
  let host: Signed;
  let manager: Signed;
  let viewer: Signed;
  let stranger: Signed;
  let traveller: Signed;
  let organisation: string;

  /** The app, the provider and the accounts of the test. The host's payout account is opened, and pending. */
  async function setUp(paymentTtlSeconds = 3600): Promise<void> {
    provider = await startProvider();
    app = await createApplication({
      databaseUrl: await testDatabaseUrl(),
      paymentTtlSeconds,
      jobsIntervalSeconds: 3600,
      paymentProviderUrl: provider.url,
      paymentProviderKey: 'sk_test_provider',
      paymentWebhookSecret: SECRET,
    });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    manager = await signIn('manager@example.com', ['host']);
    viewer = await signIn('viewer@example.com', ['traveller']);
    stranger = await signIn('stranger@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    organisation = (await send('POST', '/organisations', { name: 'Coastal Stays' }, host.token)).body.id;
    expect(
      (
        await send(
          'POST',
          `/organisations/${organisation}/members`,
          { email: manager.email, role: 'manager' },
          host.token,
        )
      ).status,
    ).toBe(201);
    expect(
      (
        await send(
          'POST',
          `/organisations/${organisation}/members`,
          { email: viewer.email, role: 'viewer' },
          host.token,
        )
      ).status,
    ).toBe(201);
    expect((await send('POST', '/hosts/me/payout-account', undefined, host.token)).status).toBe(201);
  }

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
    return { id: me.body.id, email, token: login.body.token };
  }

  const read = async (id: string, token = traveller.token): Promise<Body> =>
    (await send('GET', `/bookings/${id}`, undefined, token)).body;

  /** The provider says the payment `paymentId` succeeded, as a signed webhook. */
  async function paymentSucceeds(paymentId: string): Promise<void> {
    const body = event('payment.succeeded', { id: paymentId, fee: FEE });
    const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: signed(body),
      body,
    });
    expect(response.status).toBe(204);
  }

  /** The provider says the payout account of the host is enabled, as a signed webhook. */
  async function enableHostAccount(): Promise<void> {
    const body = event('account.updated', { id: 'acct_1', status: 'enabled' });
    const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: signed(body),
      body,
    });
    expect(response.status).toBe(204);
  }

  /**
   * A booking of the traveller's at the host's listing, with check-in in `checkInDays` days. Its listing is in the
   * organisation when `inOrganisation` says so, and in request mode when `mode` does.
   */
  async function booking(
    options: { checkInDays?: number; mode?: 'instant' | 'request'; inOrganisation?: boolean } = {},
  ): Promise<{ id: string; total: number }> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode: options.mode ?? 'instant' }, host.token);
    if (options.inOrganisation) {
      expect(
        (await send('POST', `/listings/${id}/move-to-organisation`, { organisationId: organisation }, host.token))
          .status,
      ).toBe(200);
    }
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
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
    return { id: bookingId, total: (await read(bookingId)).total };
  }

  const declare = (id: string, token = host.token) => send('POST', `/bookings/${id}/declare-paid`, undefined, token);

  it('is declared by the host of a due booking: its payment reads declared, never verified, with no deadline', async () => {
    await setUp();
    const { id, total } = await booking();

    const declared = await declare(id);

    expect(declared.status).toBe(200);
    expect(declared.body).toMatchObject({ id, status: 'confirmed' });
    expect(declared.body.payment).toEqual({
      status: 'declared',
      amount: total,
      fee: 0,
      verified: false,
      refunded: 0,
      disputed: false,
    });
    expect(await read(id)).toMatchObject({ payment: { status: 'declared', verified: false } });
    expect(await read(id, host.token)).toMatchObject({ payment: { status: 'declared', verified: false } });
  });

  it('is declared by a manager of the listing organisation, and by no one else who is not the host', async () => {
    await setUp();
    const { id } = await booking({ inOrganisation: true });

    expect((await declare(id, traveller.token)).status).toBe(403);
    expect((await declare(id, viewer.token)).status).toBe(403);
    expect((await declare(id, stranger.token)).status).toBe(404);
    expect(await read(id)).toMatchObject({ payment: { status: 'due' } });

    expect((await declare(id, manager.token)).status).toBe(200);
    expect(await read(id)).toMatchObject({ payment: { status: 'declared' } });
  });

  it('is declared once, and only a booking whose payment is due: not a paid one, nor one under way at the provider', async () => {
    await setUp();
    const declaredOnce = await booking();
    expect((await declare(declaredOnce.id)).status).toBe(200);
    const again = await declare(declaredOnce.id);
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('the booking is already declared paid');

    const paid = await booking();
    const payment = await send('POST', `/bookings/${paid.id}/pay`, undefined, traveller.token);
    expect(payment.status).toBe(201);
    const underWay = await declare(paid.id);
    expect(underWay.status).toBe(409);
    expect(underWay.body.error).toBe('a payment of the booking is under way at the payment provider');
    await paymentSucceeds(payment.body.paymentId);
    const alreadyPaid = await declare(paid.id);
    expect(alreadyPaid.status).toBe(409);
    expect(alreadyPaid.body.error).toBe('the booking is already paid');
  });

  it('is declared only for a confirmed booking, not one still waiting for its host', async () => {
    await setUp();
    const { id } = await booking({ mode: 'request' });

    const refused = await declare(id);

    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe('only a confirmed booking can be declared paid');
  });

  it('does not lapse at its deadline, while an unpaid booking of the same host does', async () => {
    await setUp(1);
    const unpaid = await booking();
    const declared = await booking();
    expect((await declare(declared.id)).status).toBe(200);

    await pastTheDeadline();
    await app.runJobs();

    expect(await read(unpaid.id)).toMatchObject({ status: 'lapsed' });
    expect(await read(declared.id)).toMatchObject({
      status: 'confirmed',
      payment: { status: 'declared', verified: false },
    });
    expect(await read(declared.id)).not.toHaveProperty('payment.dueBy');
  });

  it('cannot be paid through the provider', async () => {
    await setUp();
    const { id } = await booking();
    await declare(id);

    const paid = await send('POST', `/bookings/${id}/pay`, undefined, traveller.token);

    expect(paid.status).toBe(409);
    expect(paid.body.error).toBe(
      'the booking is declared paid by its host, so it cannot be paid at the payment provider',
    );
    expect(await read(id)).toMatchObject({ payment: { status: 'declared' } });
  });

  it('gives its host no payout, while a booking the provider said was paid does', async () => {
    await setUp();
    const declared = await booking({ checkInDays: 0 });
    const paid = await booking({ checkInDays: 0 });
    expect((await declare(declared.id)).status).toBe(200);
    const payment = await send('POST', `/bookings/${paid.id}/pay`, undefined, traveller.token);
    await paymentSucceeds(payment.body.paymentId);
    await enableHostAccount();

    await app.runJobs();

    expect(provider.payoutCalls.map(call => call.body.reference)).toEqual([paid.id]);
    const payouts = (await send('GET', '/hosts/me/payouts', undefined, host.token)).body;
    expect(payouts.map((payout: Body) => payout.bookingIds)).toEqual([[paid.id]]);
  });

  it('is cancelled with nothing refunded through the provider, and the host refunds nothing of it either', async () => {
    await setUp();
    const { id } = await booking({ checkInDays: 10 });
    await declare(id);

    const cancelled = await send('POST', `/bookings/${id}/cancel`, undefined, traveller.token);

    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({ status: 'cancelled', refund: { amount: 0, status: 'owed' } });
    await app.runJobs();
    expect(provider.refundCalls).toEqual([]);

    const hostRefund = await send(
      'POST',
      `/bookings/${id}/refunds`,
      { amount: 100, reason: 'a goodwill gesture' },
      host.token,
    );
    expect(hostRefund.status).toBe(409);
    expect(hostRefund.body.error).toBe('only a booking that was paid can be refunded');
  });

  it('keeps its dates, as a payment made does', async () => {
    await setUp();
    const { id } = await booking({ checkInDays: 10 });
    await declare(id);

    const moved = await send(
      'POST',
      `/bookings/${id}/change-dates`,
      { checkIn: dayFromToday(11), checkOut: dayFromToday(14) },
      traveller.token,
    );

    expect(moved.status).toBe(409);
    expect(moved.body.error).toBe('the booking is being paid or is paid, so its dates cannot change');
  });
});
