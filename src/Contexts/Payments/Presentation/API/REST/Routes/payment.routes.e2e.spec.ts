import { createHmac } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/** Ahead of today by `days`: a stay must start within the listing's booking window, so the fixtures are always in it. */
const ahead = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Paying a booking, over HTTP, with the provider played here: the traveller pays a confirmed booking's total at the provider,
 * asking again gives the same payment, the provider's webhooks make it paid with its fee or due again, and the rest of the
 * application reads it (docs/adr/0029-paying-a-booking.md).
 */
describe('paying a booking over the API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];
  let provider: Server | undefined;
  const SECRET = 'whsec-pay-e2e';
  const payments: Array<{ amount: number; reference: string; key?: string }> = [];

  const startProvider = async () => {
    const byKey = new Map<string, Record<string, unknown>>();
    provider = createServer((request, response) => {
      let text = '';
      request.on('data', chunk => (text += chunk));
      request.on('end', () => {
        const key = request.headers['idempotency-key'] as string | undefined;
        const body = text ? JSON.parse(text) : {};
        if (request.headers.authorization !== 'Bearer provider-key' || request.url !== '/payments') {
          response.statusCode = 401;
          response.end();
          return;
        }
        payments.push({ amount: body.amount, reference: body.reference, key });
        let payment = key ? byKey.get(key) : undefined;
        if (!payment) {
          const id = `pay_${payments.length}`;
          payment = {
            id,
            amount: body.amount,
            reference: body.reference,
            status: 'requires_payment',
            payUrl: `https://provider.test/pay/${id}`,
          };
          if (key) byKey.set(key, payment);
        }
        response.statusCode = 201;
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify(payment));
      });
    });
    await new Promise<void>(resolve => provider!.listen(0, resolve));
    const { port } = provider.address() as { port: number };
    process.env.PAYMENT_PROVIDER_URL = `http://127.0.0.1:${port}`;
    process.env.PAYMENT_PROVIDER_KEY = 'provider-key';
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-pay-e2e-'));
    payments.length = 0;
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    await new Promise(resolve => (provider ? provider.close(resolve) : resolve(undefined)));
    provider = undefined;
    rmSync(dir, { recursive: true, force: true });
    for (const name of ['DATABASE_URL', 'PAYMENT_PROVIDER_URL', 'PAYMENT_PROVIDER_KEY', 'PAYMENT_WEBHOOK_SECRET']) {
      delete process.env[name];
    }
  });

  const boot = async (): Promise<string> => {
    await startProvider();
    process.env.DATABASE_URL = await databaseFor(dir);
    process.env.TOKEN_SECRET = 'pay-e2e-secret';
    process.env.PAYMENT_WEBHOOK_SECRET = SECRET;
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const app = await createApplication({ logger });
    await app.start(0);
    apps.push(app);
    return `${app.address}/${app.apiPrefix}`;
  };

  const call = async (api: string, method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  };

  /** A provider webhook, signed as the provider signs it: HMAC-SHA256 of `<t>.<body>`. */
  const webhook = async (
    api: string,
    type: string,
    data: Record<string, unknown>,
    eventId: string = `evt_${type}_${Math.random()}`,
  ) => {
    const raw = JSON.stringify({
      id: eventId,
      type,
      created: Math.floor(Date.now() / 1000),
      data,
    });
    const t = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', SECRET).update(`${t}.${raw}`).digest('hex');
    return fetch(`${api}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` },
      body: raw,
    });
  };

  const tokenFor = async (api: string, email: string, roles: string[]) => {
    await call(api, 'POST', '/accounts', { email, password: 'a long password', roles });
    const signedIn = await call(api, 'POST', '/accounts/login', { email, password: 'a long password' });
    return signedIn.body.token as string;
  };

  const listing = async (api: string, token: string) => {
    const drafted = await call(
      api,
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 4,
        nightlyPrice: 10000,
        cleaningFee: 2500,
        cancellationPolicy: 'moderate',
      },
      token,
    );
    expect(drafted.status).toBe(201);
    expect((await call(api, 'POST', `/listings/${drafted.body.id}/publish`, undefined, token)).status).toBe(204);
    return drafted.body.id as string;
  };

  const bookStay = async (api: string, token: string, listingId: string, from: number, to: number) => {
    const quoted = await call(
      api,
      'POST',
      '/quotes',
      { listingId, checkIn: ahead(from), checkOut: ahead(to), guests: 2 },
      token,
    );
    expect(quoted.status).toBe(201);
    return call(api, 'POST', '/bookings', { quoteId: quoted.body.id }, token);
  };

  /** A confirmed booking owes its payment at once, relayed from the outbox: the read waits for that, a short while. */
  const readPayment = async (api: string, token: string, bookingId: string) => {
    for (let attempt = 0; attempt < 50; attempt++) {
      const read = await call(api, 'GET', `/bookings/${bookingId}`, undefined, token);
      if (read.body.payment) return read;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    return call(api, 'GET', `/bookings/${bookingId}`, undefined, token);
  };

  it('a confirmed booking owes its total; the traveller pays it at the provider, and asking again gives the same payment', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'pay-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'pay-traveller@example.test', ['traveller']);
    const stranger = await tokenFor(api, 'pay-stranger@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;

    const due = await readPayment(api, traveller, bookingId);
    expect(due.body.payment).toEqual({
      disputed: false,
      dueBy: expect.any(String),
      status: 'due',
      verified: false,
      amount: due.body.total,
      fee: 0,
      refunded: 0,
    });
    expect(due.body.status).toBe('confirmed');

    const paid = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    expect(paid.status).toBe(200);
    expect(paid.body.payUrl).toMatch(/^https:\/\/provider\.test\/pay\//);
    expect(payments).toEqual([{ amount: due.body.total, reference: bookingId, key: expect.any(String) }]);

    const again = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    expect(again.body).toEqual(paid.body);
    expect(payments).toHaveLength(1);

    expect((await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, host)).status).toBe(404);
    expect((await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, stranger)).status).toBe(404);
    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body.payment).toEqual({
      disputed: false,
      dueBy: expect.any(String),
      status: 'pending',
      verified: false,
      amount: due.body.total,
      fee: 0,
      refunded: 0,
    });
  });

  it('the provider says the payment succeeded: the booking is paid with its fee, its status unchanged, and it refuses a change of dates', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'paid-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'paid-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const due = await readPayment(api, traveller, bookingId);
    const paid = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);

    const received = await webhook(api, 'payment.succeeded', {
      id: paid.body.paymentId,
      status: 'succeeded',
      amount: due.body.total,
      reference: bookingId,
      fee: 317,
      refunded: 0,
    });
    expect(received.status).toBe(200);

    const read = await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller);
    expect(read.body).toMatchObject({
      status: 'confirmed',
      payment: { status: 'paid', verified: true, amount: due.body.total, fee: 317, refunded: 0 },
    });
    expect((await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe(409);

    const moved = await call(
      api,
      'POST',
      `/bookings/${bookingId}/change-dates`,
      { checkIn: ahead(50), checkOut: ahead(52) },
      traveller,
    );
    expect(moved.status).toBe(409);
  });

  it('a payment the provider says failed is due again, and the next ask is a new payment at the provider', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'fail-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'fail-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    await readPayment(api, traveller, bookingId);
    const first = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);

    expect(
      (await webhook(api, 'payment.failed', { id: first.body.paymentId, status: 'failed', reason: 'card declined' }))
        .status,
    ).toBe(200);
    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body.payment.status).toBe('due');

    const second = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    expect(second.status).toBe(200);
    expect(second.body.paymentId).not.toBe(first.body.paymentId);
    expect(payments).toHaveLength(2);
  });

  it('the provider asks the traveller to act: the payment reads requires_action with its actionUrl, asking again gives the same payment, and the provider settles it', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'sca-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'sca-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const due = await readPayment(api, traveller, bookingId);
    const paid = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    expect(paid.body).toEqual({
      paymentId: paid.body.paymentId,
      payUrl: expect.stringMatching(/^https:\/\/provider\.test\/pay\//),
      actionUrl: null,
    });

    const actionUrl = 'https://bank.test/authenticate/pay_1';
    const asked = await webhook(api, 'payment.requires_action', { id: paid.body.paymentId, actionUrl });
    expect(asked.status).toBe(200);

    const waiting = await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller);
    expect(waiting.body.payment).toEqual({
      disputed: false,
      dueBy: expect.any(String),
      status: 'requires_action',
      verified: false,
      amount: due.body.total,
      fee: 0,
      refunded: 0,
      actionUrl,
    });

    const again = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ ...paid.body, actionUrl });
    expect(payments).toHaveLength(1);

    // The provider repeats its word: nothing changes, and the payment is still waiting for the traveller.
    await webhook(api, 'payment.requires_action', { id: paid.body.paymentId, actionUrl });
    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body.payment.status).toBe(
      'requires_action',
    );

    expect(
      (await webhook(api, 'payment.succeeded', { id: paid.body.paymentId, status: 'succeeded', fee: 317 })).status,
    ).toBe(200);
    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body.payment).toEqual({
      disputed: false,
      dueBy: expect.any(String),
      status: 'paid',
      verified: true,
      amount: due.body.total,
      fee: 317,
      refunded: 0,
    });
  });

  it('a webhook the provider sends again, with the same event id, changes nothing; a word that comes late does not undo a success', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'twice-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'twice-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const due = await readPayment(api, traveller, bookingId);
    const paid = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    const providerPaymentId = paid.body.paymentId as string;
    const actionUrl = 'https://bank.test/authenticate/twice';

    const asked = { id: providerPaymentId, status: 'requires_action', actionUrl };
    expect((await webhook(api, 'payment.requires_action', asked, 'evt_asked_1')).status).toBe(200);
    expect((await webhook(api, 'payment.requires_action', asked, 'evt_asked_1')).status).toBe(200);

    const succeeded = { id: providerPaymentId, status: 'succeeded', fee: 317 };
    expect((await webhook(api, 'payment.succeeded', succeeded, 'evt_succeeded_1')).status).toBe(200);
    // Delivered again, as after a crash that came after the change: the same event, so the same answer and no change.
    expect((await webhook(api, 'payment.succeeded', succeeded, 'evt_succeeded_1')).status).toBe(200);
    // The request for action arrives after the success, with an id of its own: it is a word about a payment that moved past it.
    expect((await webhook(api, 'payment.requires_action', asked, 'evt_asked_late')).status).toBe(200);
    // A failure that arrives after the success changes nothing either.
    const failed = { id: providerPaymentId, status: 'failed', reason: 'card declined' };
    expect((await webhook(api, 'payment.failed', failed, 'evt_failed_late')).status).toBe(200);

    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body.payment).toEqual({
      disputed: false,
      dueBy: expect.any(String),
      status: 'paid',
      verified: true,
      amount: due.body.total,
      fee: 317,
      refunded: 0,
    });
  });

  it('a webhook delivered again after a newer payment is under way does not start over: the newer payment stays under way', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'redo-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'redo-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    await readPayment(api, traveller, bookingId);
    const first = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    const failed = { id: first.body.paymentId, status: 'failed', reason: 'card declined' };
    expect((await webhook(api, 'payment.failed', failed, 'evt_failed_first')).status).toBe(200);
    const second = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);

    expect((await webhook(api, 'payment.failed', failed, 'evt_failed_first')).status).toBe(200);

    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body.payment).toMatchObject({
      status: 'pending',
    });
    expect((await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller)).body.paymentId).toBe(
      second.body.paymentId,
    );
    expect(payments).toHaveLength(2);
  });

  it('a webhook about a payment nobody here knows is answered 2xx and changes nothing; a forged one is refused with 400 and changes nothing', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'unknown-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'unknown-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    await readPayment(api, traveller, bookingId);
    const paid = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);

    expect(
      (await webhook(api, 'payment.succeeded', { id: 'pay_of_another_platform', status: 'succeeded', fee: 1 })).status,
    ).toBe(200);

    const raw = JSON.stringify({
      id: 'evt_forged',
      type: 'payment.succeeded',
      created: Math.floor(Date.now() / 1000),
      data: { id: paid.body.paymentId, status: 'succeeded', fee: 1 },
    });
    const t = Math.floor(Date.now() / 1000);
    const forged = createHmac('sha256', 'not-the-secret').update(`${t}.${raw}`).digest('hex');
    const refused = await fetch(`${api}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${forged}` },
      body: raw,
    });
    expect(refused.status).toBe(400);

    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body.payment).toMatchObject({
      status: 'pending',
    });
  });

  it('a request owes nothing until its host accepts it, and then owes its total', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'req-pay-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'req-pay-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    expect((await call(api, 'PUT', `/listings/${id}/booking-mode`, { mode: 'request' }, host)).status).toBe(204);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;

    expect((await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller)).body).toMatchObject({
      status: 'requested',
      payment: null,
    });
    expect((await call(api, 'POST', `/bookings/${bookingId}/accept`, undefined, host)).status).toBe(204);

    const due = await readPayment(api, traveller, bookingId);
    expect(due.body.payment).toEqual({
      disputed: false,
      dueBy: expect.any(String),
      status: 'due',
      verified: false,
      amount: due.body.total,
      fee: 0,
      refunded: 0,
    });
  });

  it('a host refunds a paid booking: the traveller and the host read its refunds oldest first, never more than was paid, and a stranger is told it does not exist', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'refund-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'refund-traveller@example.test', ['traveller']);
    const stranger = await tokenFor(api, 'refund-stranger@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const due = await readPayment(api, traveller, bookingId);
    const total = due.body.total as number;
    const paid = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    const received = await webhook(api, 'payment.succeeded', {
      id: paid.body.paymentId,
      status: 'succeeded',
      amount: total,
      reference: bookingId,
      fee: 317,
    });
    expect(received.status).toBe(200);

    const refund = { amount: 5000, reason: 'A broken shower' };
    expect((await call(api, 'POST', `/bookings/${bookingId}/refunds`, refund, traveller)).status).toBe(403);
    expect((await call(api, 'POST', `/bookings/${bookingId}/refunds`, refund, stranger)).status).toBe(404);
    expect(
      (await call(api, 'POST', `/bookings/${bookingId}/refunds`, { amount: 0, reason: 'Nothing' }, host)).status,
    ).toBe(409);
    expect((await call(api, 'POST', `/bookings/${bookingId}/refunds`, { amount: 5000, reason: '' }, host)).status).toBe(
      409,
    );
    expect(
      (await call(api, 'POST', `/bookings/${bookingId}/refunds`, { amount: 1.5, reason: 'Half' }, host)).status,
    ).toBe(400);
    expect(
      (await call(api, 'POST', `/bookings/${bookingId}/refunds`, { amount: total + 1, reason: 'Too much' }, host))
        .status,
    ).toBe(409);

    const first = await call(api, 'POST', `/bookings/${bookingId}/refunds`, refund, host);
    expect(first.status).toBe(201);
    expect(first.body).toEqual({ id: expect.any(String) });
    const rest = await call(
      api,
      'POST',
      `/bookings/${bookingId}/refunds`,
      { amount: total - 5000, reason: 'A day lost' },
      host,
    );
    expect(rest.status).toBe(201);
    expect(
      (await call(api, 'POST', `/bookings/${bookingId}/refunds`, { amount: 1, reason: 'One more' }, host)).status,
    ).toBe(409);

    const listed = await call(api, 'GET', `/bookings/${bookingId}/refunds`, undefined, traveller);
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual([
      {
        id: first.body.id,
        amount: 5000,
        reason: 'A broken shower',
        by: expect.any(String),
        status: 'owed',
        at: expect.any(String),
      },
      {
        id: rest.body.id,
        amount: total - 5000,
        reason: 'A day lost',
        by: expect.any(String),
        status: 'owed',
        at: expect.any(String),
      },
    ]);
    expect((await call(api, 'GET', `/bookings/${bookingId}/refunds`, undefined, host)).body).toEqual(listed.body);
    expect((await call(api, 'GET', `/bookings/${bookingId}/refunds`, undefined, stranger)).status).toBe(404);
  });

  it('a manager of the organisation refunds the listing, a viewer reads its refunds and refunds none, and a cancellation is refunded by no one', async () => {
    const api = await boot();
    const owner = await tokenFor(api, 'refund-owner@example.test', ['host']);
    const manager = await tokenFor(api, 'refund-manager@example.test', ['traveller']);
    const viewer = await tokenFor(api, 'refund-viewer@example.test', ['traveller']);
    const traveller = await tokenFor(api, 'refund-guest@example.test', ['traveller']);
    const organisationId = (await call(api, 'POST', '/organisations', { name: 'Team' }, owner)).body.id as string;
    const member = (email: string, role: string) =>
      call(api, 'POST', `/organisations/${organisationId}/members`, { email, role }, owner);
    expect((await member('refund-manager@example.test', 'manager')).status).toBe(204);
    expect((await member('refund-viewer@example.test', 'viewer')).status).toBe(204);
    const id = await listing(api, owner);
    expect((await call(api, 'POST', `/listings/${id}/move-to-organisation`, { organisationId }, owner)).status).toBe(
      204,
    );
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const due = await readPayment(api, traveller, bookingId);
    const total = due.body.total as number;
    const paid = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    const received = await webhook(api, 'payment.succeeded', {
      id: paid.body.paymentId,
      status: 'succeeded',
      amount: total,
      reference: bookingId,
      fee: 317,
    });
    expect(received.status).toBe(200);

    expect(
      (await call(api, 'POST', `/bookings/${bookingId}/refunds`, { amount: 3000, reason: 'Storm' }, viewer)).status,
    ).toBe(403);
    const made = await call(api, 'POST', `/bookings/${bookingId}/refunds`, { amount: 3000, reason: 'Storm' }, manager);
    expect(made.status).toBe(201);
    expect((await call(api, 'GET', `/bookings/${bookingId}/refunds`, undefined, viewer)).body).toEqual([
      {
        id: made.body.id,
        amount: 3000,
        reason: 'Storm',
        by: expect.any(String),
        status: 'owed',
        at: expect.any(String),
      },
    ]);

    expect((await call(api, 'POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe(204);
    const listed = await call(api, 'GET', `/bookings/${bookingId}/refunds`, undefined, traveller);
    expect(listed.body[0]).toMatchObject({ id: made.body.id, by: expect.any(String) });
    const cancellation = listed.body.slice(1);
    expect(
      cancellation.every(
        (refund: { by: unknown; reason: string }) => refund.by === null && refund.reason === 'Booking cancelled',
      ),
    ).toBe(true);
    const given = listed.body.reduce((sum: number, refund: { amount: number }) => sum + refund.amount, 0);
    expect(given).toBeLessThanOrEqual(total);
  });

  it('of two refunds made at the same moment, the one that would give back more than was paid is refused', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'race-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'race-traveller@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 40, 42)).body.id as string;
    const due = await readPayment(api, traveller, bookingId);
    const total = due.body.total as number;
    const paid = await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller);
    await webhook(api, 'payment.succeeded', {
      id: paid.body.paymentId,
      status: 'succeeded',
      amount: total,
      reference: bookingId,
      fee: 317,
    });

    const refund = { amount: total - 1000, reason: 'Together' };
    const both = await Promise.all([1, 2].map(() => call(api, 'POST', `/bookings/${bookingId}/refunds`, refund, host)));
    expect(both.map(answer => answer.status).sort()).toEqual([201, 409]);
    const listed = await call(api, 'GET', `/bookings/${bookingId}/refunds`, undefined, traveller);
    expect(listed.body).toHaveLength(1);
    expect(listed.body[0].amount).toBe(total - 1000);
  });

  it('a host declares a due payment paid directly: it is never verified, never paid through the provider, and the booking stays confirmed', async () => {
    const api = await boot();
    const host = await tokenFor(api, 'direct-host@example.test', ['host']);
    const traveller = await tokenFor(api, 'direct-traveller@example.test', ['traveller']);
    const stranger = await tokenFor(api, 'direct-stranger@example.test', ['traveller']);
    const id = await listing(api, host);
    const bookingId = (await bookStay(api, traveller, id, 50, 52)).body.id as string;
    const due = await readPayment(api, traveller, bookingId);
    expect(due.body.payment.status).toBe('due');

    expect((await call(api, 'POST', `/bookings/${bookingId}/declare-paid`)).status).toBe(401);
    expect((await call(api, 'POST', `/bookings/${bookingId}/declare-paid`, undefined, traveller)).status).toBe(403);
    expect((await call(api, 'POST', `/bookings/${bookingId}/declare-paid`, undefined, stranger)).status).toBe(404);

    expect((await call(api, 'POST', `/bookings/${bookingId}/declare-paid`, undefined, host)).status).toBe(204);

    const read = await call(api, 'GET', `/bookings/${bookingId}`, undefined, traveller);
    expect(read.body.status).toBe('confirmed');
    expect(read.body.payment).toEqual({
      disputed: false,
      dueBy: expect.any(String),
      status: 'declared',
      verified: false,
      amount: due.body.total,
      fee: 0,
      refunded: 0,
    });

    expect((await call(api, 'POST', `/bookings/${bookingId}/declare-paid`, undefined, host)).status).toBe(409);
    expect((await call(api, 'POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe(409);
    expect(payments).toEqual([]);
    expect(
      (await call(api, 'POST', `/bookings/${bookingId}/refunds`, { amount: 100, reason: 'Late' }, host)).status,
    ).toBe(409);
  });
});
