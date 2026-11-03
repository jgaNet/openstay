import { testDatabaseUrl } from '../testing/test-database';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { Application, createApplication } from '../app';
import type { Movement } from './statement';
import { describeYear, earningsByMonth } from './earnings';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
type Body = any;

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
const dayFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

/**
 * The payment provider as a test double: it opens an account, a payment, a refund or a payout for each idempotency key,
 * and gives the same one back for a key it has answered.
 */
async function startProvider(): Promise<{ url: string; close(): Promise<void> }> {
  const byKey = new Map<string, Body>();
  const counts = { acct: 0, pay: 0, re: 0, po: 0 };
  const next = (kind: keyof typeof counts): string => `${kind}_${++counts[kind]}`;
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
      const opening = (kind: keyof typeof counts, make: () => Body): Body => {
        if (!byKey.has(`${kind}:${key}`)) {
          byKey.set(`${kind}:${key}`, make());
        }
        return byKey.get(`${kind}:${key}`);
      };
      if (request.url === '/accounts') {
        return answer(
          201,
          opening('acct', () => {
            const id = next('acct');
            return { id, status: 'pending', onboardingUrl: `https://onboarding.provider.example/${id}` };
          }),
        );
      }
      if (request.url === '/payments') {
        return answer(
          201,
          opening('pay', () => {
            const id = next('pay');
            return { id, status: 'requires_payment', payUrl: `https://pay.provider.example/${id}` };
          }),
        );
      }
      if (request.url === '/refunds') {
        return answer(
          201,
          opening('re', () => ({ id: next('re'), status: 'pending' })),
        );
      }
      if (request.url === '/payouts') {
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
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
}

/** The headers that sign `body` as the provider does. */
function signed(body: string): Record<string, string> {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', SECRET).update(`${timestamp}.${body}`).digest('hex');
  return { 'content-type': 'application/json', 'provider-signature': `t=${timestamp},v1=${signature}` };
}

let eventCount = 0;
const event = (type: string, data: unknown): string =>
  JSON.stringify({ id: `evt_earnings_${++eventCount}`, type, created: Math.floor(Date.now() / 1000), data });

describe("a host's earnings by month, through the provider", () => {
  let app: Application;
  let provider: { url: string; close(): Promise<void> };
  let host: { id: string; token: string };
  let otherHost: { id: string; token: string };
  let traveller: { id: string; token: string };
  const thisYear = String(new Date().getUTCFullYear());
  const thisMonth = dayFromToday(0).slice(0, 7);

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
    otherHost = await signIn('other-host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    expect((await send('POST', '/hosts/me/payout-account', undefined, host.token)).status).toBe(201);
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

  async function signIn(email: string, roles: string[]): Promise<{ id: string; token: string }> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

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

  const earnings = (year: string, token = host.token) =>
    send('GET', `/hosts/me/earnings?year=${year}`, undefined, token);

  const statement = async (from: string, to: string) =>
    send('GET', `/hosts/me/statement?from=${from}&to=${to}`, undefined, host.token);

  /** An instant booking of the traveller's at `by`'s listing, checking in today, paid through the provider (see the statement spec). */
  async function booking(
    options: { paid?: 'pending' | 'succeeded'; by?: { token: string } } = {},
  ): Promise<{ id: string; paymentId: string; total: number }> {
    const owner = options.by ?? host;
    const id = (await send('POST', '/listings', description, owner.token)).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode: 'instant' }, owner.token);
    await send('POST', `/listings/${id}/publish`, undefined, owner.token);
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
    const paymentId: string = paid.body.paymentId;
    if ((options.paid ?? 'succeeded') === 'succeeded') {
      expect(await deliver('payment.succeeded', { id: paymentId, fee: FEE })).toBe(204);
    }
    const total = (await send('GET', `/bookings/${bookingId}`, undefined, traveller.token)).body.total;
    return { id: bookingId, paymentId, total };
  }

  /** An instant booking of the host's listing that the host declares paid, without the provider's word. */
  async function declaredBooking(): Promise<void> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode: 'instant' }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    const quote = await send(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(13), guests: 1 },
      traveller.token,
    );
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token);
    expect(booked.status).toBe(201);
    expect((await send('POST', `/bookings/${booked.body.id}/declare-paid`, undefined, host.token)).status).toBe(200);
  }

  it('shows a month’s charge, fee, refund and payout as positive amounts, agreeing with the statement balance', async () => {
    const { id, total } = await booking();
    expect(
      (await send('POST', `/bookings/${id}/refunds`, { amount: 10000, reason: 'a broken lamp' }, host.token)).status,
    ).toBe(201);
    await app.runJobs();
    expect(await deliver('refund.succeeded', { id: 're_1', amount: 10000, status: 'succeeded' })).toBe(204);
    expect(await deliver('account.updated', { id: 'acct_1', status: 'enabled' })).toBe(204);
    await app.runJobs();
    expect(await deliver('payout.paid', { id: 'po_1', status: 'paid' })).toBe(204);

    const { status, body } = await earnings(thisYear);

    expect(status).toBe(200);
    expect(body).toEqual([
      { month: thisMonth, charged: total, fees: FEE, refunded: 10000, paidOut: total - FEE - 10000 },
    ]);
    expect((await statement(dayFromToday(0), dayFromToday(1))).body.balance).toBe(0);
  });

  it('counts a lost dispute as money the host gave back, as the statement does', async () => {
    const { paymentId, total } = await booking();
    expect(await deliver('dispute.created', { id: 'dp_1', payment: paymentId, amount: total })).toBe(204);
    expect(await deliver('dispute.closed', { id: 'dp_1', payment: paymentId, amount: total, outcome: 'lost' })).toBe(
      204,
    );

    const { body } = await earnings(thisYear);

    expect(body).toEqual([{ month: thisMonth, charged: total, fees: FEE, refunded: total, paidOut: 0 }]);
  });

  it('leaves out a payment the provider has not said went through, and one the host declared', async () => {
    await booking({ paid: 'pending' });
    await declaredBooking();

    expect((await earnings(thisYear)).body).toEqual([]);
  });

  it('shows a host only the money of their own bookings', async () => {
    const mine = await booking();
    const theirs = await booking({ by: otherHost });

    expect((await earnings(thisYear)).body).toEqual([
      { month: thisMonth, charged: mine.total, fees: FEE, refunded: 0, paidOut: 0 },
    ]);
    expect((await earnings(thisYear, otherHost.token)).body).toEqual([
      { month: thisMonth, charged: theirs.total, fees: FEE, refunded: 0, paidOut: 0 },
    ]);
  });

  it('shows only the year asked for', async () => {
    await booking();

    expect((await earnings(String(Number(thisYear) - 1))).body).toEqual([]);
    expect((await earnings(String(Number(thisYear) + 1))).body).toEqual([]);
  });

  it('answers 401 to a stranger, 403 to a traveller, and 400 or 422 to a year that is not one', async () => {
    expect((await send('GET', `/hosts/me/earnings?year=${thisYear}`)).status).toBe(401);
    expect((await earnings(thisYear, traveller.token)).status).toBe(403);
    expect((await send('GET', '/hosts/me/earnings', undefined, host.token)).status).toBe(400);
    for (const year of ['26', '2026-01', '20x6']) {
      expect((await earnings(year)).status).toBe(422);
    }
  });
});

describe('the earnings of a year, month by month', () => {
  const at = (day: string, time = '10:00:00.000') => `${day}T${time}Z`;
  const movement = (time: string, type: Movement['type'], bookingId: string, amount: number): Movement => ({
    at: time,
    type,
    bookingId,
    amount,
  });

  it('reads a year written as four digits, and says what is not one', () => {
    expect(describeYear('2026')).toBe('2026');
    expect(describeYear(2026)).toEqual({ status: 400, error: expect.any(String) });
    expect(describeYear(undefined)).toEqual({ status: 400, error: expect.any(String) });
    for (const value of ['26', '2026-01', '20x6', '20266']) {
      expect(describeYear(value)).toEqual({ status: 422, error: expect.any(String) });
    }
  });

  it('groups each movement into the month it settled in, UTC, and lists the months in order', () => {
    const movements = [
      movement(at('2026-03-02'), 'payout', 'b1', -9000),
      movement(at('2026-01-10'), 'charge', 'b1', 10000),
      movement(at('2026-01-10'), 'fee', 'b1', -300),
      movement(at('2026-01-31', '23:59:59.000'), 'charge', 'b3', 1000),
      movement(at('2026-02-01', '00:00:00.000'), 'charge', 'b2', 5000),
      movement(at('2026-12-31'), 'refund', 'b2', -2000),
    ];

    expect(earningsByMonth(movements, '2026')).toEqual([
      { month: '2026-01', charged: 11000, fees: 300, refunded: 0, paidOut: 0 },
      { month: '2026-02', charged: 5000, fees: 0, refunded: 0, paidOut: 0 },
      { month: '2026-03', charged: 0, fees: 0, refunded: 0, paidOut: 9000 },
      { month: '2026-12', charged: 0, fees: 0, refunded: 2000, paidOut: 0 },
    ]);
  });

  it('adds a refund and a lost dispute to what was refunded, and leaves out the other years', () => {
    const movements = [
      movement(at('2026-05-04'), 'refund', 'b1', -1000),
      movement(at('2026-05-09'), 'dispute', 'b1', -4000),
      movement(at('2025-05-09'), 'charge', 'b1', 99999),
      movement(at('2027-01-01'), 'payout', 'b1', -99999),
    ];

    expect(earningsByMonth(movements, '2026')).toEqual([
      { month: '2026-05', charged: 0, fees: 0, refunded: 5000, paidOut: 0 },
    ]);
  });

  it('gives no months for a year with nothing in it', () => {
    expect(earningsByMonth([movement(at('2025-05-09'), 'charge', 'b1', 100)], '2026')).toEqual([]);
    expect(earningsByMonth([], '2026')).toEqual([]);
  });
});
