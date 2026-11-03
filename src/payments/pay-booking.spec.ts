import { testDatabaseUrl } from '../testing/test-database';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { Application, createApplication } from '../app';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
type Body = any;
interface Reply {
  status: number;
  body: Body;
}
interface Signed {
  id: string;
  token: string;
}
interface ProviderCall {
  readonly body: { amount: number; reference: string };
  readonly key: string;
}
/** The provider as a test double: `ok` opens payments the way it does, `down` fails, `malformed` answers nonsense. */
interface ProviderDouble {
  url: string;
  readonly calls: ProviderCall[];
  mode: 'ok' | 'down' | 'malformed';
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

const DAY_MS = 24 * 60 * 60 * 1000;
/** `YYYY-MM-DD` for the day `days` after today, in UTC. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Starts the provider double. It keeps the payment it made for each idempotency key, so the same key gets the same
 * payment, as the provider does.
 */
async function startProvider(): Promise<ProviderDouble> {
  const made = new Map<string, unknown>();
  let next = 1;
  const double: ProviderDouble = {
    url: '',
    calls: [],
    mode: 'ok',
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
  const server: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const body = JSON.parse(raw);
      const key = String(request.headers['idempotency-key']);
      double.calls.push({ body, key });
      if (double.mode === 'down') {
        response.writeHead(500);
        response.end();
        return;
      }
      if (double.mode === 'malformed') {
        response.writeHead(201, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ id: 'pay_x', status: 'succeeded', payUrl: 'https://pay.provider.example/x' }));
        return;
      }
      if (!made.has(key)) {
        const id = `pay_${next++}`;
        made.set(key, {
          id,
          amount: body.amount,
          reference: body.reference,
          status: 'requires_payment',
          payUrl: `https://pay.provider.example/${id}`,
        });
      }
      response.writeHead(201, { 'content-type': 'application/json' });
      response.end(JSON.stringify(made.get(key)));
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

/** The headers that sign `body` as the provider does: `t=<unix seconds>,v1=<HMAC-SHA256 of "<t>.<body>">`. */
function signed(body: string, secret = SECRET, timestamp = Math.floor(Date.now() / 1000)): Record<string, string> {
  const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return { 'content-type': 'application/json', 'provider-signature': `t=${timestamp},v1=${signature}` };
}

let eventCount = 0;
/** A webhook event of `type` about `data`, as the provider sends it: a new event each time, with its own id. */
const event = (type: string, data: unknown): string =>
  JSON.stringify({ id: `evt_${++eventCount}`, type, created: Math.floor(Date.now() / 1000), data });

/** Sends a request to `on`, the server it is addressed to, and reads its JSON answer. */
async function call(on: Application, method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (token !== undefined) {
    headers.authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${on.address}/${on.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

async function signInAt(on: Application, email: string, roles: string[]): Promise<Signed> {
  await call(on, 'POST', '/accounts', { email, password: PASSWORD, roles });
  const login = await call(on, 'POST', '/accounts/login', { email, password: PASSWORD });
  const me = await call(on, 'GET', '/accounts/me', undefined, login.body.token);
  return { id: me.body.id, token: login.body.token };
}

describe('paying a booking', () => {
  let app: Application;
  let provider: ProviderDouble | undefined;
  let host: Signed;
  let traveller: Signed;
  let otherTraveller: Signed;

  /** Starts the application, with the provider unless told otherwise, and signs in its accounts. */
  async function setUp(options: { withProvider?: boolean } = {}): Promise<void> {
    provider = options.withProvider === false ? undefined : await startProvider();
    app = await createApplication({
      databaseUrl: await testDatabaseUrl(),
      paymentProviderUrl: provider?.url,
      paymentProviderKey: provider ? 'sk_test_provider' : undefined,
      paymentWebhookSecret: SECRET,
    });
    await app.start(0);
    host = await signInAt(app, 'host@example.com', ['host']);
    traveller = await signInAt(app, 'traveller@example.com', ['traveller']);
    otherTraveller = await signInAt(app, 'someone@example.com', ['traveller']);
  }

  afterEach(async () => {
    await app?.stop();
    await provider?.close();
    provider = undefined;
  });

  const send = (method: string, path: string, body?: unknown, token?: string) => call(app, method, path, body, token);

  /** A published listing of the host's, in `mode`. */
  async function listing(mode: 'instant' | 'request' = 'instant'): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  /** The traveller's booking of the nights from `fromDays` to `toDays` after today: confirmed at once, or a request. */
  async function bookingFor(listingId: string, fromDays = 10, toDays = 13, token = traveller.token): Promise<string> {
    const quote = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(fromDays), checkOut: dayFromToday(toDays), guests: 1 },
      token,
    );
    expect(quote.status).toBe(201);
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, token);
    expect(booked.status).toBe(201);
    return booked.body.id;
  }

  /** A confirmed booking of the traveller's, from a listing published in instant mode. */
  async function confirmedBooking(): Promise<string> {
    return bookingFor(await listing('instant'));
  }

  const read = (id: string, token = traveller.token) => send('GET', `/bookings/${id}`, undefined, token);
  const pay = (id: string, token = traveller.token) => send('POST', `/bookings/${id}/pay`, undefined, token);
  const paymentOf = async (id: string) => (await read(id)).body.payment;

  /** Posts a raw body with headers to the provider's webhook. */
  async function webhook(body: string, headers: Record<string, string>): Promise<Reply> {
    const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers,
      body,
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }

  const paymentData = (id: string, fee = 300) => ({
    id,
    amount: 38500,
    reference: 'booking',
    status: 'succeeded',
    fee,
  });

  /** Sends the provider's signed `body`, and reads the answer. */
  const deliver = (body: string) => webhook(body, signed(body));

  it('shows a confirmed booking as due for its total, with no fee', async () => {
    await setUp();
    const id = await confirmedBooking();
    const booking = (await read(id)).body;

    expect(booking.payment).toEqual({
      status: 'due',
      amount: booking.total,
      fee: 0,
      verified: false,
      disputed: false,
      refunded: 0,
      dueBy: expect.any(String),
    });
  });

  it('owes nothing for a request waiting for its host, and is due once the host accepts it', async () => {
    await setUp();
    const id = await bookingFor(await listing('request'));
    expect((await read(id)).body.payment).toBeNull();

    await send('POST', `/bookings/${id}/accept`, undefined, host.token);
    expect((await paymentOf(id)).status).toBe('due');
  });

  it('asks the provider for the total with the booking as reference, and gives the traveller its payment', async () => {
    await setUp();
    const id = await confirmedBooking();
    const total = (await read(id)).body.total;

    const paid = await pay(id);
    expect(paid.status).toBe(201);
    expect(paid.body).toEqual({ paymentId: 'pay_1', payUrl: 'https://pay.provider.example/pay_1' });
    expect(provider?.calls).toHaveLength(1);
    expect(provider?.calls[0].body).toEqual({ amount: total, reference: id });
    expect(await paymentOf(id)).toEqual({
      status: 'pending',
      amount: total,
      fee: 0,
      verified: false,
      disputed: false,
      refunded: 0,
      dueBy: expect.any(String),
    });
  });

  it('gives the same payment to an ask made while a payment is under way, and asks the provider once', async () => {
    await setUp();
    const id = await confirmedBooking();
    const first = await pay(id);
    const again = await pay(id);

    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(provider?.calls).toHaveLength(1);
  });

  it('gives one payment to two asks sent at once', async () => {
    await setUp();
    const id = await confirmedBooking();
    const [a, b] = await Promise.all([pay(id), pay(id)]);

    expect(a.body.paymentId).toBe(b.body.paymentId);
    expect((await paymentOf(id)).status).toBe('pending');
  });

  it('is paid only when the provider says so, with the fee it gave, and the booking keeps its status', async () => {
    await setUp();
    const id = await confirmedBooking();
    const paid = await pay(id);

    expect((await deliver(event('payment.succeeded', paymentData(paid.body.paymentId, 287)))).status).toBe(204);
    const booking = (await read(id)).body;
    expect(booking.payment).toEqual({
      status: 'paid',
      amount: booking.total,
      fee: 287,
      verified: true,
      refunded: 0,
      disputed: false,
    });
    expect(booking.status).toBe('confirmed');
  });

  it('is not paid again once paid', async () => {
    await setUp();
    const id = await confirmedBooking();
    const paid = await pay(id);
    await deliver(event('payment.succeeded', paymentData(paid.body.paymentId)));

    const again = await pay(id);
    expect(again.status).toBe(409);
    expect(provider?.calls).toHaveLength(1);
  });

  it('is due again when the payment fails, and a new payment is made for it', async () => {
    await setUp();
    const id = await confirmedBooking();
    const first = await pay(id);
    await deliver(event('payment.failed', { id: first.body.paymentId, status: 'failed', reason: 'declined' }));
    expect((await paymentOf(id)).status).toBe('due');

    const second = await pay(id);
    expect(second.status).toBe(201);
    expect(second.body.paymentId).not.toBe(first.body.paymentId);
    expect(provider?.calls[1].key).not.toBe(provider?.calls[0].key);
  });

  it('keeps a payment that succeeded paid, whatever a later failure says', async () => {
    await setUp();
    const id = await confirmedBooking();
    const paid = await pay(id);
    await deliver(event('payment.succeeded', paymentData(paid.body.paymentId)));
    await deliver(event('payment.failed', { id: paid.body.paymentId, status: 'failed', reason: 'late' }));

    expect((await paymentOf(id)).status).toBe('paid');
  });

  it('is only the traveller who pays: the host is refused, a stranger is told there is no such booking', async () => {
    await setUp();
    const id = await confirmedBooking();

    expect((await pay(id, host.token)).status).toBe(403);
    expect((await pay(id, otherTraveller.token)).status).toBe(404);
    expect((await pay(id, host.token)).body).toEqual({ error: 'only the traveller of the booking can pay for it' });
    expect(provider?.calls).toHaveLength(0);
  });

  it('shows the payment to the host, and not to a stranger', async () => {
    await setUp();
    const id = await confirmedBooking();
    await pay(id);

    expect((await read(id, host.token)).body.payment.status).toBe('pending');
    expect((await read(id, otherTraveller.token)).status).toBe(404);
  });

  it('refuses to pay a request waiting for its host', async () => {
    await setUp();
    const id = await bookingFor(await listing('request'));

    expect((await pay(id)).status).toBe(409);
    expect(provider?.calls).toHaveLength(0);
  });

  it('refuses to pay a cancelled booking', async () => {
    await setUp();
    const id = await confirmedBooking();
    await send('POST', `/bookings/${id}/cancel`, undefined, traveller.token);

    expect((await pay(id)).status).toBe(409);
    expect(provider?.calls).toHaveLength(0);
  });

  it('refuses to change the dates of a booking under way or paid, and allows it once a payment failed', async () => {
    await setUp();
    const id = await confirmedBooking();
    const changeTo = () =>
      send(
        'POST',
        `/bookings/${id}/change-dates`,
        { checkIn: dayFromToday(20), checkOut: dayFromToday(23) },
        traveller.token,
      );

    const first = await pay(id);
    expect((await changeTo()).status).toBe(409);

    await deliver(event('payment.succeeded', paymentData(first.body.paymentId)));
    expect((await changeTo()).status).toBe(409);
    expect((await read(id)).body.checkIn).toBe(dayFromToday(10));
  });

  it('allows the dates to change while the only payment has failed', async () => {
    await setUp();
    const id = await confirmedBooking();
    const first = await pay(id);
    await deliver(event('payment.failed', { id: first.body.paymentId, status: 'failed', reason: 'declined' }));

    const changed = await send(
      'POST',
      `/bookings/${id}/change-dates`,
      { checkIn: dayFromToday(20), checkOut: dayFromToday(23) },
      traveller.token,
    );
    expect(changed.status).toBe(200);
    expect(changed.body.payment.status).toBe('due');
  });

  it('leaves nothing paid when the provider does not answer, and pays once it does', async () => {
    await setUp();
    const id = await confirmedBooking();
    provider!.mode = 'down';

    expect((await pay(id)).status).toBe(502);
    expect((await paymentOf(id)).status).toBe('due');

    provider!.mode = 'ok';
    expect((await pay(id)).status).toBe(201);
  });

  it('refuses a provider answer that names no payment', async () => {
    await setUp();
    const id = await confirmedBooking();
    provider!.mode = 'malformed';

    expect((await pay(id)).status).toBe(502);
    expect((await paymentOf(id)).status).toBe('due');
  });

  it('refuses to pay on a server with no provider, and still shows the payment', async () => {
    await setUp({ withProvider: false });
    const id = await confirmedBooking();

    expect((await pay(id)).status).toBe(503);
    expect((await paymentOf(id)).status).toBe('due');
  });

  it('refuses a payment webhook whose signature does not match, and changes nothing', async () => {
    await setUp();
    const id = await confirmedBooking();
    const paid = await pay(id);
    const body = event('payment.succeeded', paymentData(paid.body.paymentId));

    expect((await webhook(body, signed(body, 'whsec_wrong'))).status).toBe(400);
    expect((await paymentOf(id)).status).toBe('pending');
  });

  it('refuses a succeeded payment whose fee is not a whole number of cents, and records nothing', async () => {
    await setUp();
    const id = await confirmedBooking();
    const paid = await pay(id);

    expect((await deliver(event('payment.succeeded', paymentData(paid.body.paymentId, 2.5)))).status).toBe(400);
    expect((await paymentOf(id)).status).toBe('pending');
  });

  it('refuses a payment event that names no payment', async () => {
    await setUp();
    expect((await deliver(event('payment.failed', { status: 'failed' }))).status).toBe(400);
  });

  it('answers 2xx to a payment it does not know, and changes nothing', async () => {
    await setUp();
    const id = await confirmedBooking();
    expect((await deliver(event('payment.succeeded', paymentData('pay_unknown')))).status).toBe(204);
    expect((await paymentOf(id)).status).toBe('due');
  });

  describe('strong authentication', () => {
    const actionPage = (paymentId: string) => `https://bank.example/authenticate/${paymentId}`;
    const requiresAction = (paymentId: string, actionUrl = actionPage(paymentId)) =>
      deliver(event('payment.requires_action', { id: paymentId, actionUrl }));

    it('shows a payment that requires action as requires_action, with the page the traveller acts at', async () => {
      await setUp();
      const id = await confirmedBooking();
      const paid = await pay(id);
      expect((await requiresAction(paid.body.paymentId)).status).toBe(204);

      const booking = (await read(id)).body;
      expect(booking.payment).toEqual({
        status: 'requires_action',
        amount: booking.total,
        fee: 0,
        verified: false,
        disputed: false,
        refunded: 0,
        actionUrl: actionPage(paid.body.paymentId),
        dueBy: expect.any(String),
      });
      expect(booking.status).toBe('confirmed');
      expect((await read(id, host.token)).body.payment.status).toBe('requires_action');
    });

    it('stays requires_action for a traveller who never acts, until the provider says it succeeded, with its fee', async () => {
      await setUp();
      const id = await confirmedBooking();
      const paid = await pay(id);
      await requiresAction(paid.body.paymentId);
      await requiresAction(paid.body.paymentId);
      expect((await paymentOf(id)).status).toBe('requires_action');

      await deliver(event('payment.succeeded', paymentData(paid.body.paymentId, 310)));
      const booking = (await read(id)).body;
      expect(booking.payment).toEqual({
        status: 'paid',
        amount: booking.total,
        fee: 310,
        verified: true,
        refunded: 0,
        disputed: false,
      });
    });

    it('is due again when the provider says the payment failed after action, and a new payment is made', async () => {
      await setUp();
      const id = await confirmedBooking();
      const first = await pay(id);
      await requiresAction(first.body.paymentId);
      await deliver(event('payment.failed', { id: first.body.paymentId, status: 'failed', reason: 'declined' }));
      expect((await paymentOf(id)).status).toBe('due');

      const second = await pay(id);
      expect(second.status).toBe(201);
      expect(second.body).toEqual({ paymentId: 'pay_2', payUrl: 'https://pay.provider.example/pay_2' });
    });

    it('gives the same payment and its page to an ask made while the traveller must act, and asks the provider once', async () => {
      await setUp();
      const id = await confirmedBooking();
      const first = await pay(id);
      await requiresAction(first.body.paymentId);

      const again = await pay(id);
      expect(again.status).toBe(200);
      expect(again.body).toEqual({
        paymentId: first.body.paymentId,
        payUrl: first.body.payUrl,
        actionUrl: actionPage(first.body.paymentId),
      });
      expect(provider?.calls).toHaveLength(1);
    });

    it('gives no action page for a payment that is only waiting to be paid', async () => {
      await setUp();
      const id = await confirmedBooking();
      const first = await pay(id);

      expect((await pay(id)).body).toEqual({ paymentId: first.body.paymentId, payUrl: first.body.payUrl });
      expect(await paymentOf(id)).toEqual({
        status: 'pending',
        amount: (await read(id)).body.total,
        fee: 0,
        verified: false,
        disputed: false,
        refunded: 0,
        dueBy: expect.any(String),
      });
    });

    it('takes the page the provider gives with its latest requires_action', async () => {
      await setUp();
      const id = await confirmedBooking();
      const paid = await pay(id);
      await requiresAction(paid.body.paymentId, 'https://bank.example/first');
      await requiresAction(paid.body.paymentId, 'https://bank.example/second');

      expect((await paymentOf(id)).actionUrl).toBe('https://bank.example/second');
    });

    it('keeps a payment that succeeded paid, whatever a later requires_action says', async () => {
      await setUp();
      const id = await confirmedBooking();
      const paid = await pay(id);
      await deliver(event('payment.succeeded', paymentData(paid.body.paymentId)));
      await requiresAction(paid.body.paymentId);

      const booking = (await read(id)).body;
      expect(booking.payment).toEqual({
        status: 'paid',
        amount: booking.total,
        fee: 300,
        verified: true,
        refunded: 0,
        disputed: false,
      });
    });

    it('keeps the dates of a booking whose payment requires action', async () => {
      await setUp();
      const id = await confirmedBooking();
      const paid = await pay(id);
      await requiresAction(paid.body.paymentId);

      const changed = await send(
        'POST',
        `/bookings/${id}/change-dates`,
        { checkIn: dayFromToday(20), checkOut: dayFromToday(23) },
        traveller.token,
      );
      expect(changed.status).toBe(409);
    });

    it('refuses a requires_action event with no action page, and changes nothing', async () => {
      await setUp();
      const id = await confirmedBooking();
      const paid = await pay(id);

      const missing = event('payment.requires_action', { id: paid.body.paymentId });
      expect((await deliver(missing)).status).toBe(400);
      const blank = event('payment.requires_action', { id: paid.body.paymentId, actionUrl: '' });
      expect((await deliver(blank)).status).toBe(400);
      expect((await paymentOf(id)).status).toBe('pending');
    });

    it('refuses a requires_action event that names no payment', async () => {
      await setUp();
      const body = event('payment.requires_action', { actionUrl: actionPage('pay_x') });
      expect((await deliver(body)).status).toBe(400);
    });
  });
});

describe('webhooks as they come', () => {
  let app: Application;
  let provider: ProviderDouble | undefined;
  let host: Signed;
  let traveller: Signed;

  async function setUp(): Promise<void> {
    provider = await startProvider();
    app = await createApplication({
      databaseUrl: await testDatabaseUrl(),
      paymentProviderUrl: provider.url,
      paymentProviderKey: 'sk_test_provider',
      paymentWebhookSecret: SECRET,
    });
    await app.start(0);
    host = await signInAt(app, 'host@example.com', ['host']);
    traveller = await signInAt(app, 'traveller@example.com', ['traveller']);
  }

  afterEach(async () => {
    await app?.stop();
    await provider?.close();
    provider = undefined;
  });

  const send = (method: string, path: string, body?: unknown, token?: string) => call(app, method, path, body, token);
  const read = (id: string) => send('GET', `/bookings/${id}`, undefined, traveller.token);
  const paymentOf = async (id: string) => (await read(id)).body.payment;

  /** A confirmed booking of the traveller's, which the traveller may pay. */
  async function confirmedBooking(): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/booking-mode`, { mode: 'instant' }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    const quote = await send(
      'POST',
      '/quotes',
      { listingId: id, checkIn: dayFromToday(10), checkOut: dayFromToday(13), guests: 1 },
      traveller.token,
    );
    return (await send('POST', '/bookings', { quoteId: quote.body.id }, traveller.token)).body.id;
  }

  /** Posts `body` to the provider's webhook, signed as the provider signs it, and answers the status. */
  async function deliver(body: string): Promise<number> {
    const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: signed(body),
      body,
    });
    return response.status;
  }

  const actionPage = (paymentId: string, page: string) => `https://bank.example/${page}/${paymentId}`;

  it('does not undo a payment that requires action at a later page when an earlier event is delivered again', async () => {
    await setUp();
    const id = await confirmedBooking();
    const paymentId = (await send('POST', `/bookings/${id}/pay`, undefined, traveller.token)).body.paymentId;
    const first = event('payment.requires_action', { id: paymentId, actionUrl: actionPage(paymentId, 'first') });
    const second = event('payment.requires_action', { id: paymentId, actionUrl: actionPage(paymentId, 'second') });

    expect(await deliver(first)).toBe(204);
    expect(await deliver(second)).toBe(204);
    expect(await deliver(first)).toBe(204);

    expect((await paymentOf(id)).actionUrl).toBe(actionPage(paymentId, 'second'));
  });

  it('keeps a payment that succeeded paid when its requires_action arrives after the success, and when it is delivered again', async () => {
    await setUp();
    const id = await confirmedBooking();
    const paymentId = (await send('POST', `/bookings/${id}/pay`, undefined, traveller.token)).body.paymentId;
    const succeeded = event('payment.succeeded', {
      id: paymentId,
      amount: 38500,
      reference: 'booking',
      status: 'succeeded',
      fee: 300,
    });
    const late = event('payment.requires_action', { id: paymentId, actionUrl: actionPage(paymentId, 'late') });

    expect(await deliver(succeeded)).toBe(204);
    expect(await deliver(late)).toBe(204);
    expect(await deliver(succeeded)).toBe(204);

    expect(await paymentOf(id)).toEqual({
      status: 'paid',
      amount: (await read(id)).body.total,
      fee: 300,
      verified: true,
      disputed: false,
      refunded: 0,
    });
  });

  it('keeps a payment that failed due, when its requires_action arrives after the failure', async () => {
    await setUp();
    const id = await confirmedBooking();
    const paymentId = (await send('POST', `/bookings/${id}/pay`, undefined, traveller.token)).body.paymentId;

    expect(await deliver(event('payment.failed', { id: paymentId, status: 'failed', reason: 'declined' }))).toBe(204);
    expect(
      await deliver(event('payment.requires_action', { id: paymentId, actionUrl: actionPage(paymentId, 'x') })),
    ).toBe(204);

    expect((await paymentOf(id)).status).toBe('due');
  });

  it('refuses a payment event with no id of its own, and changes nothing', async () => {
    await setUp();
    const id = await confirmedBooking();
    const paymentId = (await send('POST', `/bookings/${id}/pay`, undefined, traveller.token)).body.paymentId;
    const noId = JSON.stringify({
      type: 'payment.succeeded',
      created: Math.floor(Date.now() / 1000),
      data: { id: paymentId, status: 'succeeded', fee: 300 },
    });

    expect(await deliver(noId)).toBe(400);
    expect((await paymentOf(id)).status).toBe('pending');
  });
});
