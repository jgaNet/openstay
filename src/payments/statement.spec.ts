import { testDatabaseUrl } from '../testing/test-database';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { Application, createApplication } from '../app';
import { statementOf, type Movement } from './statement';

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
  JSON.stringify({ id: `evt_statement_${++eventCount}`, type, created: Math.floor(Date.now() / 1000), data });

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe("a host's statement, through the provider", () => {
  let app: Application;
  let provider: { url: string; close(): Promise<void> };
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

  const statement = async (from: string, to: string, token = host.token) =>
    send('GET', `/hosts/me/statement?from=${from}&to=${to}`, undefined, token);

  /**
   * An instant booking of the traveller's at `by`'s listing, checking in today. `paid` says how far its payment got: `pending`
   * makes one the provider has not said anything about, `succeeded` has the provider say it went through, with `FEE`.
   */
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

  it('lists a payment and its fee, at the time the provider said so, and balances them', async () => {
    const before = Date.now();
    const { id, total } = await booking();
    const after = Date.now();

    const { status, body } = await statement(dayFromToday(0), dayFromToday(1));

    expect(status).toBe(200);
    expect(body.lines).toEqual([
      { at: expect.any(String), type: 'charge', bookingId: id, amount: total },
      { at: expect.any(String), type: 'fee', bookingId: id, amount: -FEE },
    ]);
    const at = Date.parse(body.lines[0].at);
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(after);
    expect(body.lines[1].at).toBe(body.lines[0].at);
    expect(body.balance).toBe(total - FEE);
  });

  it('leaves out a payment the provider has not said went through, and a refund that is pending or failed', async () => {
    await booking({ paid: 'pending' });
    const { id } = await booking();
    expect(
      (await send('POST', `/bookings/${id}/refunds`, { amount: 5000, reason: 'a broken lamp' }, host.token)).status,
    ).toBe(201);
    await app.runJobs();

    const pending = await statement(dayFromToday(0), dayFromToday(1));
    expect(pending.body.lines.map((line: Body) => line.type)).toEqual(['charge', 'fee']);

    expect(await deliver('refund.failed', { id: 're_1', amount: 5000, status: 'failed' })).toBe(204);
    const failed = await statement(dayFromToday(0), dayFromToday(1));
    expect(failed.body.lines.map((line: Body) => line.type)).toEqual(['charge', 'fee']);
    expect(failed.body.balance).toBe(pending.body.balance);
  });

  it('shows a refund and a payout as they settle, each negative, and balances to nothing once both are through', async () => {
    const { id, total } = await booking();
    expect(
      (await send('POST', `/bookings/${id}/refunds`, { amount: 10000, reason: 'a broken lamp' }, host.token)).status,
    ).toBe(201);
    await app.runJobs();
    expect(await deliver('refund.succeeded', { id: 're_1', amount: 10000, status: 'succeeded' })).toBe(204);
    expect(await deliver('account.updated', { id: 'acct_1', status: 'enabled' })).toBe(204);
    await app.runJobs();

    const pendingPayout = await statement(dayFromToday(0), dayFromToday(1));
    expect(pendingPayout.body.lines.map((line: Body) => [line.type, line.amount])).toEqual([
      ['charge', total],
      ['fee', -FEE],
      ['refund', -10000],
    ]);
    expect(pendingPayout.body.balance).toBe(total - FEE - 10000);

    expect(await deliver('payout.paid', { id: 'po_1', status: 'paid' })).toBe(204);
    const settled = await statement(dayFromToday(0), dayFromToday(1));
    expect(settled.body.lines.map((line: Body) => [line.bookingId, line.type, line.amount])).toEqual([
      [id, 'charge', total],
      [id, 'fee', -FEE],
      [id, 'refund', -10000],
      [id, 'payout', -(total - FEE - 10000)],
    ]);
    expect(settled.body.balance).toBe(0);
    for (const line of settled.body.lines.slice(1)) {
      expect(Date.parse(line.at)).not.toBeNaN();
    }
  });

  it('keeps the payout out until the provider says it is paid', async () => {
    const { total } = await booking();
    expect(await deliver('account.updated', { id: 'acct_1', status: 'enabled' })).toBe(204);
    await app.runJobs();

    const { body } = await statement(dayFromToday(0), dayFromToday(1));
    expect(body.lines.map((line: Body) => line.type)).toEqual(['charge', 'fee']);
    expect(body.balance).toBe(total - FEE);
  });

  it('takes the days from its first up to the day before its last, and its balance counts the days before it', async () => {
    const { total } = await booking();

    const earlier = await statement(dayFromToday(-2), dayFromToday(-1));
    expect(earlier.body).toEqual({ lines: [], balance: 0 });

    // Today's movement is not before the end of a range ending today.
    const untilToday = await statement(dayFromToday(-1), dayFromToday(0));
    expect(untilToday.body).toEqual({ lines: [], balance: 0 });

    const later = await statement(dayFromToday(1), dayFromToday(2));
    expect(later.body).toEqual({ lines: [], balance: total - FEE });
  });

  it('lists the movements oldest first, each payment’s charge before its fee', async () => {
    const first = await booking();
    await sleep(5);
    const second = await booking();

    const { body } = await statement(dayFromToday(0), dayFromToday(1));

    expect(body.lines.map((line: Body) => [line.bookingId, line.type])).toEqual([
      [first.id, 'charge'],
      [first.id, 'fee'],
      [second.id, 'charge'],
      [second.id, 'fee'],
    ]);
    const times = body.lines.map((line: Body) => Date.parse(line.at));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(body.balance).toBe(first.total + second.total - 2 * FEE);
  });

  it('shows a host only the money of their own bookings', async () => {
    const mine = await booking();
    const theirs = await booking({ by: otherHost });

    const hosted = await statement(dayFromToday(0), dayFromToday(1));
    expect(hosted.body.lines.map((line: Body) => line.bookingId)).toEqual([mine.id, mine.id]);
    expect(hosted.body.balance).toBe(mine.total - FEE);
    const other = await statement(dayFromToday(0), dayFromToday(1), otherHost.token);
    expect(other.body.lines.map((line: Body) => line.bookingId)).toEqual([theirs.id, theirs.id]);
    expect(other.body.balance).toBe(theirs.total - FEE);
  });

  it('answers 401 to a stranger, 403 to a traveller, and 400 or 422 to a range that is not one', async () => {
    const from = dayFromToday(0);
    const to = dayFromToday(1);
    expect((await send('GET', `/hosts/me/statement?from=${from}&to=${to}`)).status).toBe(401);
    expect((await statement(from, to, traveller.token)).status).toBe(403);
    expect((await send('GET', `/hosts/me/statement?to=${to}`, undefined, host.token)).status).toBe(400);
    expect((await statement(to, from)).status).toBe(422);
    expect((await statement('2026-02-30', to)).status).toBe(422);
  });
});

describe('the statement of a range of movements', () => {
  const at = (day: string, time = '10:00:00.000') => `${day}T${time}Z`;
  const movement = (time: string, type: Movement['type'], bookingId: string, amount: number): Movement => ({
    at: time,
    type,
    bookingId,
    amount,
  });

  it('keeps the lines of its days and sums every movement before its end', () => {
    const movements = [
      movement(at('2026-01-01'), 'charge', 'b1', 10000),
      movement(at('2026-01-02'), 'fee', 'b1', -300),
      movement(at('2026-01-05'), 'payout', 'b1', -9700),
    ];

    expect(statementOf(movements, '2026-01-02', '2026-01-06')).toEqual({
      lines: [movements[1], movements[2]],
      balance: 0,
    });
    expect(statementOf(movements, '2026-01-03', '2026-01-05')).toEqual({ lines: [], balance: 9700 });
  });

  it('leaves out what settled on or after the day its range ends, and sorts what it keeps', () => {
    const movements = [
      movement(at('2026-01-06'), 'charge', 'b1', 500),
      movement(at('2026-01-02', '09:00:00.000'), 'charge', 'b2', 700),
      movement(at('2026-01-05'), 'refund', 'b1', -100),
    ];

    expect(statementOf(movements, '2026-01-01', '2026-01-06')).toEqual({
      lines: [movements[1], movements[2]],
      balance: 600,
    });
  });

  it('puts a charge before its fee at the same moment, and groups what settled together by booking', () => {
    const time = at('2026-01-02');
    const movements = [
      movement(time, 'fee', 'b2', -300),
      movement(time, 'fee', 'b1', -300),
      movement(time, 'charge', 'b2', 10000),
      movement(time, 'charge', 'b1', 10000),
    ];

    expect(statementOf(movements, '2026-01-01', '2026-01-03').lines.map(line => [line.bookingId, line.type])).toEqual([
      ['b1', 'charge'],
      ['b1', 'fee'],
      ['b2', 'charge'],
      ['b2', 'fee'],
    ]);
  });
});
