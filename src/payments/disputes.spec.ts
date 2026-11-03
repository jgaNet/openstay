import { testDatabaseUrl } from '../testing/test-database';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { Application, createApplication } from '../app';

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
 * The payment provider as a test double: it opens an account, a payment or a payout for each idempotency key, and gives the
 * same one back for a key it has answered.
 */
async function startProvider(): Promise<{ url: string; close(): Promise<void> }> {
  const byKey = new Map<string, Body>();
  const counts = { acct: 0, pay: 0, po: 0 };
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

describe('disputes of a payment', () => {
  let app: Application;
  let provider: { url: string; close(): Promise<void> };
  let host: { id: string; token: string };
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
    traveller = await signIn('traveller@example.com', ['traveller']);
    expect((await send('POST', '/hosts/me/payout-account', undefined, host.token)).status).toBe(201);
    // The provider enables the host's account, so that a booking that is not held is paid out.
    expect(await deliver('account.updated', { id: 'acct_1', reference: 'host', status: 'enabled' })).toBe(204);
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

  /** A signed webhook with `type` and `data`, under the event id `id` (a new one unless given): answers its status. */
  async function deliver(type: string, data: unknown, id = `evt_dispute_${++eventCount}`): Promise<number> {
    const body = JSON.stringify({ id, type, created: Math.floor(Date.now() / 1000), data });
    const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: signed(body),
      body,
    });
    return response.status;
  }

  const statement = async (from: string, to: string) =>
    send('GET', `/hosts/me/statement?from=${from}&to=${to}`, undefined, host.token);

  const payouts = async () => (await send('GET', '/hosts/me/payouts', undefined, host.token)).body as Body[];

  /** The booking as the traveller sees it: its payment. */
  async function paymentOf(id: string): Promise<Body> {
    return (await send('GET', `/bookings/${id}`, undefined, traveller.token)).body.payment;
  }

  /**
   * An instant booking of the traveller's at the host's listing, checking in today, paid through the provider, which says it
   * went through with `FEE`.
   */
  async function paidBooking(): Promise<{ id: string; paymentId: string; total: number }> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode: 'instant' }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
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
    expect(await deliver('payment.succeeded', { id: paymentId, fee: FEE })).toBe(204);
    const total = (await send('GET', `/bookings/${bookingId}`, undefined, traveller.token)).body.total;
    return { id: bookingId, paymentId, total };
  }

  it('shows a payment as disputed while its dispute is open, then with the outcome it closed with', async () => {
    const { id, paymentId, total } = await paidBooking();
    expect(await paymentOf(id)).toMatchObject({ status: 'paid', disputed: false });
    expect(await paymentOf(id)).not.toHaveProperty('dispute');

    expect(await deliver('dispute.created', { id: 'dp_1', payment: paymentId, amount: total })).toBe(204);
    expect(await paymentOf(id)).toMatchObject({ status: 'paid', verified: true, disputed: true });
    expect(await paymentOf(id)).not.toHaveProperty('dispute');

    expect(await deliver('dispute.closed', { id: 'dp_1', payment: paymentId, amount: total, outcome: 'won' })).toBe(
      204,
    );
    const won = await paymentOf(id);
    expect(won).toMatchObject({ status: 'paid', disputed: false, dispute: { outcome: 'won' } });
  });

  it('pays the host as before once a dispute is won, held in the meantime', async () => {
    const { paymentId, total } = await paidBooking();
    await deliver('dispute.created', { id: 'dp_1', payment: paymentId, amount: total });
    await app.runJobs();
    expect(await payouts()).toEqual([]);

    await deliver('dispute.closed', { id: 'dp_1', payment: paymentId, amount: total, outcome: 'won' });
    await app.runJobs();
    expect(await payouts()).toEqual([
      {
        id: 'po_1',
        reference: expect.any(String),
        bookingIds: [expect.any(String)],
        amount: total - FEE,
        status: 'pending',
        at: expect.any(String),
      },
    ]);
    const statementOfDay = await statement(dayFromToday(0), dayFromToday(1));
    expect(statementOfDay.body.lines.map((line: Body) => line.type)).toEqual(['charge', 'fee']);
  });

  it('holds the payout of a disputed booking, and pays the host nothing more once the dispute is lost', async () => {
    const { id, paymentId, total } = await paidBooking();
    await deliver('dispute.created', { id: 'dp_1', payment: paymentId, amount: total });
    await app.runJobs();
    expect(await payouts()).toEqual([]);

    await deliver('dispute.closed', { id: 'dp_1', payment: paymentId, amount: total, outcome: 'lost' });
    await app.runJobs();
    expect(await payouts()).toEqual([]);
    expect(await paymentOf(id)).toMatchObject({ disputed: false, dispute: { outcome: 'lost' } });

    const { body, status } = await statement(dayFromToday(0), dayFromToday(1));
    expect(status).toBe(200);
    expect(body.lines).toEqual([
      { at: expect.any(String), type: 'charge', bookingId: id, amount: total },
      { at: expect.any(String), type: 'fee', bookingId: id, amount: -FEE },
      { at: expect.any(String), type: 'dispute', bookingId: id, amount: -total },
    ]);
    expect(body.balance).toBe(-FEE);
  });

  it('leaves a booking already paid out as it is when its dispute is lost, and still shows the dispute on the statement', async () => {
    const { id, paymentId, total } = await paidBooking();
    await app.runJobs();
    const [paid] = await payouts();
    expect(paid.status).toBe('pending');
    expect(await deliver('payout.paid', { id: paid.id, amount: total - FEE })).toBe(204);

    await deliver('dispute.created', { id: 'dp_1', payment: paymentId, amount: total });
    await deliver('dispute.closed', { id: 'dp_1', payment: paymentId, amount: total, outcome: 'lost' });
    await app.runJobs();
    expect(await payouts()).toEqual([expect.objectContaining({ id: paid.id, amount: total - FEE, status: 'paid' })]);

    const { body } = await statement(dayFromToday(0), dayFromToday(1));
    expect(body.lines.map((line: Body) => [line.type, line.amount])).toEqual([
      ['charge', total],
      ['fee', -FEE],
      ['payout', -(total - FEE)],
      ['dispute', -total],
    ]);
    expect(body.balance).toBe(-total);
    expect(await paymentOf(id)).toMatchObject({ disputed: false, dispute: { outcome: 'lost' } });
  });

  it('keeps a dispute closed: a dispute created after it closed does not reopen it, nor does a second outcome change it', async () => {
    const { id, paymentId, total } = await paidBooking();
    expect(await deliver('dispute.closed', { id: 'dp_1', payment: paymentId, amount: total, outcome: 'won' })).toBe(
      204,
    );
    expect(await deliver('dispute.created', { id: 'dp_1', payment: paymentId, amount: total })).toBe(204);
    expect(await deliver('dispute.closed', { id: 'dp_1', payment: paymentId, amount: total, outcome: 'lost' })).toBe(
      204,
    );

    expect(await paymentOf(id)).toMatchObject({ disputed: false, dispute: { outcome: 'won' } });
    await app.runJobs();
    expect(await payouts()).toHaveLength(1);
  });

  it('answers a dispute for a payment it does not know with 204, and changes nothing', async () => {
    const { id, total } = await paidBooking();
    expect(await deliver('dispute.created', { id: 'dp_9', payment: 'pay_unknown', amount: total })).toBe(204);
    expect(await paymentOf(id)).toMatchObject({ disputed: false });
    expect(await paymentOf(id)).not.toHaveProperty('dispute');
  });

  it('refuses a dispute event that names no dispute or payment, or a disputed amount or outcome that is not one, and changes nothing', async () => {
    const { id, paymentId, total } = await paidBooking();
    expect(await deliver('dispute.created', { payment: paymentId, amount: total })).toBe(400);
    expect(await deliver('dispute.created', { id: 'dp_1', amount: total })).toBe(400);
    expect(await deliver('dispute.created', { id: 'dp_1', payment: paymentId, amount: 12.5 })).toBe(400);
    expect(await deliver('dispute.created', { id: 'dp_1', payment: paymentId, amount: 0 })).toBe(400);
    expect(await deliver('dispute.closed', { id: 'dp_1', payment: paymentId, amount: total, outcome: 'maybe' })).toBe(
      400,
    );
    expect(await deliver('dispute.closed', { id: 'dp_1', payment: paymentId, amount: total })).toBe(400);

    expect(await paymentOf(id)).toMatchObject({ disputed: false });
    expect(await paymentOf(id)).not.toHaveProperty('dispute');
  });

  it('shows no dispute on a payment that was never disputed', async () => {
    const { id } = await paidBooking();
    const payment = await paymentOf(id);
    expect(payment).toMatchObject({ status: 'paid', disputed: false });
    expect(payment).not.toHaveProperty('dispute');
  });
});
