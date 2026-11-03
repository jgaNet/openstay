import { testDatabaseUrl } from '../testing/test-database';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { Application, createApplication } from '../app';
import type { ProviderTransaction } from './payment-provider';
import { reconcile } from './reconciliation';
import type { Movement } from './statement';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
type Body = any;

const PASSWORD = 'correct horse';
const SECRET = 'whsec_test';
const FEE = 300;
const ADMIN_EMAIL = 'admin@example.com';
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
const dayFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

function transaction(type: ProviderTransaction['type'], reference: string, amount: number): ProviderTransaction {
  return { id: `tx_${type}_${reference}_${amount}`, type, amount, reference };
}

function movement(type: Movement['type'], bookingId: string, amount: number): Movement {
  return { at: '2026-11-03T10:00:00.000Z', type, bookingId, amount };
}

describe('reconcile', () => {
  it('counts the pairs that agree, and lists nothing', () => {
    const provider = [transaction('charge', 'a', 1000), transaction('fee', 'a', -30)];
    const openstay = [movement('charge', 'a', 1000), movement('fee', 'a', -30)];

    expect(reconcile(provider, openstay)).toEqual({ matched: 2, mismatches: [] });
  });

  it('adds up the amounts of each side before it compares them', () => {
    const provider = [transaction('charge', 'a', 600), transaction('charge', 'a', 400)];
    const openstay = [movement('charge', 'a', 1000)];

    expect(reconcile(provider, openstay)).toEqual({ matched: 1, mismatches: [] });
  });

  it('lists a movement the provider has and OpenStay does not, with OpenStay’s side null', () => {
    expect(reconcile([transaction('dispute', 'a', -500)], [])).toEqual({
      matched: 0,
      mismatches: [{ type: 'dispute', reference: 'a', provider: -500, openstay: null }],
    });
  });

  it('lists a movement OpenStay has and the provider does not, with the provider’s side null', () => {
    expect(reconcile([], [movement('fee', 'a', -30)])).toEqual({
      matched: 0,
      mismatches: [{ type: 'fee', reference: 'a', provider: null, openstay: -30 }],
    });
  });

  it('lists a pair whose amounts differ, with both amounts', () => {
    const provider = [transaction('refund', 'a', -900)];
    const openstay = [movement('refund', 'a', -1000)];

    expect(reconcile(provider, openstay)).toEqual({
      matched: 0,
      mismatches: [{ type: 'refund', reference: 'a', provider: -900, openstay: -1000 }],
    });
  });

  it('pairs movements by type as well as by reference', () => {
    const provider = [transaction('charge', 'a', 1000)];
    const openstay = [movement('refund', 'a', -1000)];

    expect(reconcile(provider, openstay).mismatches).toEqual([
      { type: 'charge', reference: 'a', provider: 1000, openstay: null },
      { type: 'refund', reference: 'a', provider: null, openstay: -1000 },
    ]);
  });

  it('counts a transaction of amount zero as a movement, present on its side', () => {
    expect(reconcile([transaction('fee', 'a', 0)], [])).toEqual({
      matched: 0,
      mismatches: [{ type: 'fee', reference: 'a', provider: 0, openstay: null }],
    });
  });

  it('orders the mismatches by reference, then by type', () => {
    const provider = [transaction('payout', 'b', -5), transaction('fee', 'a', -1), transaction('charge', 'a', 9)];
    const openstay = [movement('refund', 'a', -2)];

    expect(reconcile(provider, openstay).mismatches.map(({ reference, type }) => [reference, type])).toEqual([
      ['a', 'charge'],
      ['a', 'fee'],
      ['a', 'refund'],
      ['b', 'payout'],
    ]);
  });

  it('is empty on a day with no movement on either side', () => {
    expect(reconcile([], [])).toEqual({ matched: 0, mismatches: [] });
  });
});

describe('reconciliation through the API', () => {
  let app: Application;
  let provider: ProviderDouble;
  let admin: { id: string; token: string };
  let host: { id: string; token: string };
  let otherHost: { id: string; token: string };
  let traveller: { id: string; token: string };

  beforeEach(async () => {
    provider = await startProvider();
    app = await createApplication({
      databaseUrl: await testDatabaseUrl(),
      jobsIntervalSeconds: 3600,
      paymentProviderUrl: provider.url,
      paymentProviderKey: 'sk_test_provider',
      paymentWebhookSecret: SECRET,
      // The list is written as an operator writes it: spaces, capitals, an empty entry.
      adminEmails: ` Admin@Example.com , ops@example.com,`,
    });
    await app.start(0);
    admin = await signIn(ADMIN_EMAIL, ['traveller']);
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other-host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    expect((await send('POST', '/hosts/me/payout-account', undefined, host.token)).status).toBe(201);
  });

  afterEach(async () => {
    await app.stop();
    await provider.close();
  });

  async function call(base: Application, method: string, path: string, body?: unknown, token?: string) {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${base.address}/${base.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? (JSON.parse(text) as Body) : undefined };
  }

  const send = (method: string, path: string, body?: unknown, token?: string) => call(app, method, path, body, token);

  async function signIn(email: string, roles: string[]): Promise<{ id: string; token: string }> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  let eventCount = 0;

  /** A webhook, signed, with `type` and `data`: answers its status. */
  async function deliver(type: string, data: unknown): Promise<number> {
    const body = JSON.stringify({
      id: `evt_reconciliation_${(eventCount += 1)}`,
      type,
      created: Math.floor(Date.now() / 1000),
      data,
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', SECRET).update(`${timestamp}.${body}`).digest('hex');
    const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': `t=${timestamp},v1=${signature}` },
      body,
    });
    return response.status;
  }

  const reconciliation = (date: string, token = admin.token) =>
    send('GET', `/admin/reconciliation?date=${date}`, undefined, token);

  /**
   * An instant booking of the traveller's at `by`'s listing, checking in today, paid through the provider and settled with
   * `FEE` as its fee.
   */
  async function booking(by: { token: string } = host): Promise<{ id: string; total: number; paymentId: string }> {
    const id = (await send('POST', '/listings', description, by.token)).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode: 'instant' }, by.token);
    await send('POST', `/listings/${id}/publish`, undefined, by.token);
    const quote = await send(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(0), checkOut: dayFromToday(3), guests: 1 },
      traveller.token,
    );
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
    expect(booked.status).toBe(201);
    const bookingId: string = booked.body.id;
    const paid = await send('POST', `/bookings/${bookingId}/pay`, undefined, traveller.token);
    expect(paid.status).toBe(201);
    expect(await deliver('payment.succeeded', { id: paid.body.paymentId, fee: FEE })).toBe(204);
    const total = (await send('GET', `/bookings/${bookingId}`, undefined, traveller.token)).body.total;
    return { id: bookingId, total, paymentId: paid.body.paymentId };
  }

  it('answers 401 to a stranger, 403 to a host and a traveller, and 200 to an administrator', async () => {
    const today = dayFromToday(0);
    expect((await call(app, 'GET', `/admin/reconciliation?date=${today}`)).status).toBe(401);
    expect((await reconciliation(today, host.token)).status).toBe(403);
    expect((await reconciliation(today, traveller.token)).status).toBe(403);
    expect((await reconciliation(today)).status).toBe(200);
  });

  it('answers 400 to a request without a date, and 422 to a date that is not a real one', async () => {
    expect((await send('GET', '/admin/reconciliation', undefined, admin.token)).status).toBe(400);
    expect((await reconciliation('2026-02-30')).status).toBe(422);
    expect((await reconciliation('tomorrow')).status).toBe(422);
  });

  it('matches every movement the provider lists for the day: a payment, its fee, a refund and a payout', async () => {
    const { id, total } = await booking();
    expect(
      (await send('POST', `/bookings/${id}/refunds`, { amount: 10000, reason: 'a broken lamp' }, host.token)).status,
    ).toBe(201);
    await app.runJobs();
    expect(await deliver('refund.succeeded', { id: 're_1', amount: 10000, status: 'succeeded' })).toBe(204);
    expect(await deliver('account.updated', { id: 'acct_1', status: 'enabled' })).toBe(204);
    await app.runJobs();
    expect(await deliver('payout.paid', { id: 'po_1', status: 'paid' })).toBe(204);
    const today = dayFromToday(0);
    provider.list(today, [
      { id: 'tx_1', type: 'charge', amount: total, reference: id },
      { id: 'tx_2', type: 'fee', amount: -FEE, reference: id },
      { id: 'tx_3', type: 'refund', amount: -10000, reference: id },
      { id: 'tx_4', type: 'payout', amount: -(total - FEE - 10000), reference: id },
    ]);

    const { status, body } = await reconciliation(today);

    expect(status).toBe(200);
    expect(body).toEqual({ date: today, matched: 4, mismatches: [] });
  });

  it('lists what the provider and OpenStay disagree on, each with both amounts', async () => {
    const { id, total } = await booking();
    const today = dayFromToday(0);
    provider.list(today, [
      // Its amount differs from OpenStay's.
      { id: 'tx_1', type: 'charge', amount: total - 100, reference: id },
      // Not listed: OpenStay has the fee, the provider does not.
      { id: 'tx_2', type: 'dispute', amount: -500, reference: id },
    ]);

    const { body } = await reconciliation(today);

    expect(body.matched).toBe(0);
    expect(body.mismatches).toHaveLength(3);
    expect(body.mismatches).toEqual(
      expect.arrayContaining([
        { type: 'charge', reference: id, provider: total - 100, openstay: total },
        { type: 'fee', reference: id, provider: null, openstay: -FEE },
        { type: 'dispute', reference: id, provider: -500, openstay: null },
      ]),
    );
  });

  it('matches a dispute the provider closed as lost with the same dispute on the day it was closed', async () => {
    const { id, total, paymentId } = await booking();
    expect(await deliver('dispute.created', { id: 'dp_1', payment: paymentId, amount: total })).toBe(204);
    expect(await deliver('dispute.closed', { id: 'dp_1', payment: paymentId, amount: total, outcome: 'lost' })).toBe(
      204,
    );
    const today = dayFromToday(0);
    provider.list(today, [
      { id: 'tx_1', type: 'charge', amount: total, reference: id },
      { id: 'tx_2', type: 'fee', amount: -FEE, reference: id },
      { id: 'tx_3', type: 'dispute', amount: -total, reference: id },
    ]);

    const { body } = await reconciliation(today);

    expect(body).toEqual({ date: today, matched: 3, mismatches: [] });
  });

  it('compares a day only with the movements of that day, and the provider’s listing of it', async () => {
    const { id, total } = await booking();
    const tomorrow = dayFromToday(1);
    // Today's movements are not tomorrow's, so the provider's charge for tomorrow has nothing to match.
    provider.list(tomorrow, [{ id: 'tx_1', type: 'charge', amount: total, reference: id }]);

    const { body } = await reconciliation(tomorrow);

    expect(body).toEqual({
      date: tomorrow,
      matched: 0,
      mismatches: [{ type: 'charge', reference: id, provider: total, openstay: null }],
    });
  });

  it('counts the movements of every host’s bookings, not only the administrator’s own', async () => {
    const mine = await booking(host);
    const theirs = await booking(otherHost);
    const today = dayFromToday(0);
    provider.list(today, [
      { id: 'tx_1', type: 'charge', amount: mine.total, reference: mine.id },
      { id: 'tx_2', type: 'fee', amount: -FEE, reference: mine.id },
      { id: 'tx_3', type: 'charge', amount: theirs.total, reference: theirs.id },
      { id: 'tx_4', type: 'fee', amount: -FEE, reference: theirs.id },
    ]);

    const { body } = await reconciliation(today);

    expect(body).toEqual({ date: today, matched: 4, mismatches: [] });
  });

  it('answers 502 when the provider cannot list the day', async () => {
    provider.fail(true);

    expect((await reconciliation(dayFromToday(0))).status).toBe(502);
  });

  it('answers 503 on a server with no payment provider', async () => {
    const bare = await createApplication({
      databaseUrl: await testDatabaseUrl(),
      jobsIntervalSeconds: 3600,
      adminEmails: ADMIN_EMAIL,
    });
    await bare.start(0);
    try {
      await call(bare, 'POST', '/accounts', { email: ADMIN_EMAIL, password: PASSWORD, roles: ['traveller'] });
      const login = await call(bare, 'POST', '/accounts/login', { email: ADMIN_EMAIL, password: PASSWORD });

      const { status } = await call(
        bare,
        'GET',
        `/admin/reconciliation?date=${dayFromToday(0)}`,
        undefined,
        login.body.token,
      );

      expect(status).toBe(503);
    } finally {
      await bare.stop();
    }
  });
});

interface ProviderDouble {
  readonly url: string;
  /** Sets the transactions the provider lists for `date`. */
  list(date: string, transactions: Body[]): void;
  /** Makes the provider refuse every read of its transactions, or answer them again. */
  fail(on: boolean): void;
  close(): Promise<void>;
}

/**
 * The payment provider as a test double: it opens an account, a payment, a refund or a payout for each idempotency key, gives
 * the same one back for a key it has answered, and lists the transactions set for each day.
 */
async function startProvider(): Promise<ProviderDouble> {
  const byKey = new Map<string, Body>();
  const counts = { acct: 0, pay: 0, re: 0, po: 0 };
  const next = (kind: keyof typeof counts): string => `${kind}_${++counts[kind]}`;
  const listed = new Map<string, Body[]>();
  let failing = false;
  const server: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const answer = (status: number, json: unknown) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(json));
      };
      const url = new URL(request.url ?? '/', 'http://provider.test');
      if (request.method === 'GET' && url.pathname === '/transactions') {
        if (failing) {
          return answer(500, { error: 'the provider is down' });
        }
        return answer(200, listed.get(url.searchParams.get('date') ?? '') ?? []);
      }
      const body = JSON.parse(raw);
      const key = String(request.headers['idempotency-key']);
      const opening = (kind: keyof typeof counts, make: () => Body): Body => {
        if (!byKey.has(`${kind}:${key}`)) {
          byKey.set(`${kind}:${key}`, make());
        }
        return byKey.get(`${kind}:${key}`);
      };
      if (url.pathname === '/accounts') {
        return answer(
          201,
          opening('acct', () => {
            const id = next('acct');
            return { id, status: 'pending', onboardingUrl: `https://onboarding.provider.example/${id}` };
          }),
        );
      }
      if (url.pathname === '/payments') {
        return answer(
          201,
          opening('pay', () => {
            const id = next('pay');
            return { id, status: 'requires_payment', payUrl: `https://pay.provider.example/${id}` };
          }),
        );
      }
      if (url.pathname === '/refunds') {
        return answer(
          201,
          opening('re', () => ({ id: next('re'), status: 'pending' })),
        );
      }
      if (url.pathname === '/payouts') {
        return answer(
          201,
          opening('po', () => ({ id: next('po'), amount: body.amount, status: 'pending' })),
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
  return {
    url: `http://127.0.0.1:${address.port}`,
    list(date, transactions) {
      listed.set(date, transactions);
    },
    fail(on) {
      failing = on;
    },
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
}
