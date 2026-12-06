import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A refund on an approval, over HTTP (ADR 100, ADR 119): the preview prepares the intention — what is refundable now, what would
 * remain, the digest — for whoever may refund, and refuses what the refund would; a refund asked for with the approval waits for
 * the person; granting refunds the amount and the reason the approval carries, and the approval reads executed with the refund's
 * id; a refund decided in between is a mismatch, and the approval is failed and given back; from the web, a refund needs none.
 * Paying and declaring a payment made directly run at the grant the same way. The application runs against a fake of the
 * provider, which takes every refund it is asked.
 */
const PROVIDER_KEY = 'sk_test_refund_approvals';
const WEBHOOK_SECRET = 'whsec_test_refund_approvals';

let provider: Server;
let providerUrl: string;
let providerPayments = 0;
let providerRefunds = 0;

beforeAll(async () => {
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) {
        response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"key"}');
        return;
      }
      const body = JSON.parse(raw) as { amount: number; reference: string; payment?: string };
      if (request.url === '/refunds') {
        providerRefunds += 1;
        response.writeHead(201, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            id: `re_${providerRefunds}`,
            payment: body.payment,
            amount: body.amount,
            reference: body.reference,
            status: 'pending',
          }),
        );
        return;
      }
      providerPayments += 1;
      const id = `pay_${providerPayments}`;
      response.writeHead(201, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          id,
          amount: body.amount,
          reference: body.reference,
          status: 'requires_payment',
          payUrl: `https://provider.test/pay/${id}`,
        }),
      );
    });
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
  providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>(resolve => provider.close(() => resolve()));
});

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
    paymentWebhookSecret: WEBHOOK_SECRET,
    jobsIntervalSeconds: 1,
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; error?: string; result?: Record<string, unknown> };
async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}
async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}
async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}
async function webhook(event: unknown): Promise<number> {
  const raw = JSON.stringify(event);
  const at = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', WEBHOOK_SECRET).update(`${at}.${raw}`).digest('hex');
  const response = await fetch(`${api}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${at},v1=${v1}` },
    body: raw,
  });
  return response.status;
}
type Booking = { total: number; payment: { status: string } | null };
const readBooking = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;
async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let attempt = 0; attempt < 400 && !done(value); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 20));
    value = await read();
  }
  if (!done(value)) throw new Error('The condition never held');
  return value;
}

/** A paid booking at the host's listing: drafted, published, quoted, booked, paid at the provider, and said paid by its webhook. */
let paidBookings = 0;
async function paidBooking(host: string, traveller: string): Promise<string> {
  const listing = {
    title: 'A place',
    city: 'Porto',
    capacity: 2,
    nightlyPrice: 10000,
    cleaningFee: 2000,
    cancellationPolicy: 'flexible',
  };
  const listingId = (await command('POST', '/listings', listing, host)).result!.id as string;
  await command('POST', `/listings/${listingId}/publish`, undefined, host);
  const quoteId = (
    await command('POST', '/quotes', { listingId, checkIn: '2027-10-02', checkOut: '2027-10-05', guests: 2 }, traveller)
  ).result!.id as string;
  const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
  const booked = await readBooking(bookingId, traveller);
  expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');
  paidBookings += 1;
  expect(
    await webhook({
      id: `evt_refund_approvals_pay_${paidBookings}`,
      type: 'payment.succeeded',
      created: paidBookings,
      data: { id: `pay_${paidBookings}`, amount: booked.total, reference: bookingId, status: 'succeeded', fee: 360 },
    }),
  ).toBe(200);
  await waitFor(
    () => readBooking(bookingId, traveller),
    paid => paid.payment?.status === 'paid',
  );
  return bookingId;
}

type Preview = {
  bookingId: string;
  amount: number;
  currency: string;
  refundable: number;
  remainingAfter: number;
  digest: string;
};
const preview = (bookingId: string, amount: string, token: string) =>
  request('GET', `/bookings/${bookingId}/refunds/preview?amount=${amount}`, undefined, token);

const soon = () => new Date(Date.now() + 30 * 60_000).toISOString();
async function approvalFor(token: string, bookingId: string, digest: string, amount: number): Promise<string> {
  const asked = await request(
    'POST',
    '/accounts/me/approvals',
    {
      operation: 'RefundBooking',
      intentionId: bookingId,
      digest,
      expiresAt: soon(),
      arguments: { amount, reason: 'Broken shower' },
    },
    token,
  );
  expect(asked.status).toBe(201);
  return ((await asked.json()) as { id: string }).id;
}
const refund = (token: string, bookingId: string, amount: number, approvalId?: string) =>
  command('POST', `/bookings/${bookingId}/refunds`, { amount, reason: 'Broken shower', approvalId }, token);
type Approval = { id: string; status: string; result: unknown; error: { name: string; status: number } | null };
const approvalsOf = async (token: string): Promise<Approval[]> =>
  (await (await request('GET', '/accounts/me/approvals', undefined, token)).json()) as Approval[];

describe('Accounts → Payments (Approvals)', () => {
  it('previews the refund for whoever may refund, and refunds what the approval carries, by the booking’s id, when the person grants it', async () => {
    const host = await account('refund-approval-host-1@example.com', ['host']);
    const traveller = await account('refund-approval-traveller-1@example.com', ['traveller']);
    const bookingId = await paidBooking(host, traveller);

    const seen = await preview(bookingId, '2500', host);
    expect(seen.status).toBe(200);
    const intention = (await seen.json()) as Preview;
    expect(intention).toMatchObject({
      bookingId,
      amount: 2500,
      currency: 'EUR',
      refundable: 32000,
      remainingAfter: 29500,
    });
    expect(intention.digest).toMatch(/^[0-9a-f]{64}$/);

    // The preview refuses what the refund would: the traveller may not, an amount above what is refundable, one that is not cents.
    expect((await preview(bookingId, '2500', traveller)).status).toBe(403);
    const tooMuch = await preview(bookingId, '32001', host);
    expect(tooMuch.status).toBe(400);
    expect(await tooMuch.json()).toMatchObject({ error: 'RefundExceedsPaid' });
    expect(await (await preview(bookingId, '12.5', host)).json()).toMatchObject({ error: 'InvalidRefundAmount' });
    expect((await request('GET', `/bookings/${bookingId}/refunds/preview?amount=2500`)).status).toBe(401);

    const approvalId = await approvalFor(host, bookingId, intention.digest, 2500);
    expect(await refund(host, bookingId, 2500, approvalId)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalNotGranted',
    });
    // Another amount than the one approved is a mismatch.
    expect(await refund(host, bookingId, 2000, approvalId)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalMismatch',
    });
    expect((await approvalsOf(host)).find(view => view.id === approvalId)).toMatchObject({ status: 'pending' });

    // Granting refunds the amount and the reason the approval carries, as the host: executed, with the refund's id.
    expect((await command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, host)).status).toBe(
      'SUCCESS',
    );
    expect((await approvalsOf(host)).find(view => view.id === approvalId)).toMatchObject({
      status: 'executed',
      result: { id: expect.any(String) },
      error: null,
    });
    expect(await refund(host, bookingId, 2500, approvalId)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalAlreadyUsed',
    });

    // What is refundable moved: the earlier digest is another, and a second preview says so.
    const again = (await (await preview(bookingId, '2500', host)).json()) as Preview;
    expect(again).toMatchObject({ refundable: 29500, remainingAfter: 27000 });
    expect(again.digest).not.toBe(intention.digest);
  });

  it('fails an approval once a refund was decided in between, and asks none from the web', async () => {
    const host = await account('refund-approval-host-2@example.com', ['host']);
    const traveller = await account('refund-approval-traveller-2@example.com', ['traveller']);
    const bookingId = await paidBooking(host, traveller);

    const intention = (await (await preview(bookingId, '1000', host)).json()) as Preview;
    const approvalId = await approvalFor(host, bookingId, intention.digest, 1000);

    // From the web, under the host's own session, a refund needs no approval; it changes what is refundable. Granted after, the
    // approval binds what was refundable before: a mismatch, and it is failed and given back.
    expect((await refund(host, bookingId, 500)).status).toBe('SUCCESS');
    await command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, host);
    expect((await approvalsOf(host)).find(view => view.id === approvalId)).toMatchObject({
      status: 'failed',
      error: { name: 'ApprovalMismatch', status: 422 },
    });
    expect(await refund(host, bookingId, 1000, approvalId)).toMatchObject({
      status: 'ERROR',
      error: 'ApprovalMismatch',
    });

    expect(await refund(host, bookingId, 1000, 'nope')).toMatchObject({ status: 'ERROR', error: 'ApprovalNotFound' });
    expect(
      (await request('POST', `/bookings/${bookingId}/refunds`, { amount: 1000, reason: 'x', approvalId: 3 }, host))
        .status,
    ).toBe(400);
  });
});

describe('Listings → Payments (ListingActors)', () => {
  it('lets the host of the listing the booking is at preview a refund, by the listing id Listings answered, and no other host', async () => {
    const host = await account('refund-approval-host-3@example.com', ['host']);
    const otherHost = await account('refund-approval-host-4@example.com', ['host']);
    const traveller = await account('refund-approval-traveller-3@example.com', ['traveller']);
    const bookingId = await paidBooking(host, traveller);

    // Payments asks Listings who manages the listing the payment is at, by the id the listing request answered.
    const listingId = (
      (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller)).json()) as { listingId: string }
    ).listingId;
    expect(await (await request('GET', `/listings/${listingId}`)).json()).toMatchObject({ id: listingId });
    expect((await preview(bookingId, '1000', host)).status).toBe(200);
    const refused = await preview(bookingId, '1000', otherHost);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: 'NotAllowed' });
  });
});

describe('Accounts → Payments (Approvals: paying at the provider)', () => {
  it('starts the payment on the approval the request answered, by the booking’s id, when the traveller grants it, bound to the payment as it stood; from the web none is asked', async () => {
    const host = await account('pay-approval-host-1@example.com', ['host']);
    const traveller = await account('pay-approval-traveller-1@example.com', ['traveller']);
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A place',
          city: 'Porto',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 2000,
          cancellationPolicy: 'flexible',
        },
        host,
      )
    ).result!.id as string;
    await command('POST', `/listings/${listingId}/publish`, undefined, host);
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-11-02', checkOut: '2027-11-05', guests: 2 },
        traveller,
      )
    ).result!.id as string;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;

    // The payment as it stands, with the digest that binds an approval to it; the traveller reads it as a party.
    const due = (await (await request('GET', `/bookings/${bookingId}/payment`, undefined, traveller)).json()) as {
      status: string;
      digest: string;
    };
    expect(due.status).toBe('due');
    const asked = await request(
      'POST',
      '/accounts/me/approvals',
      { operation: 'PayBooking', intentionId: bookingId, digest: due.digest, expiresAt: soon() },
      traveller,
    );
    expect(asked.status).toBe(201);
    const approvalId = ((await asked.json()) as { id: string }).id;
    const pay = (approval?: string) =>
      command('POST', `/bookings/${bookingId}/pay`, approval ? { approvalId: approval } : undefined, traveller);

    expect(await pay(approvalId)).toMatchObject({ status: 'ERROR', error: 'ApprovalNotGranted' });
    expect((await readBooking(bookingId, traveller)).payment).toMatchObject({ status: 'due' });

    // Granting starts the payment, as the traveller: the approval reads executed, its result the provider's page.
    await command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, traveller);
    const started = (await approvalsOf(traveller)).find(view => view.id === approvalId)!;
    expect(started).toMatchObject({
      status: 'executed',
      result: { paymentId: expect.any(String), payUrl: expect.stringMatching(/^https:/) },
    });
    expect((await readBooking(bookingId, traveller)).payment).toMatchObject({ status: 'pending' });
    expect(await pay(approvalId)).toMatchObject({ status: 'ERROR', error: 'ApprovalAlreadyUsed' });

    // The payment moved: an approval bound to it as it was due is a mismatch now, failed and given back; from the web none is
    // asked, and a payment under way answers the same page.
    const stale = await request(
      'POST',
      '/accounts/me/approvals',
      { operation: 'PayBooking', intentionId: bookingId, digest: due.digest, expiresAt: soon() },
      traveller,
    );
    const staleId = ((await stale.json()) as { id: string }).id;
    await command('POST', `/accounts/me/approvals/${staleId}/grant`, undefined, traveller);
    expect((await approvalsOf(traveller)).find(view => view.id === staleId)).toMatchObject({
      status: 'failed',
      error: { name: 'ApprovalMismatch', status: 422 },
    });
    expect(await pay(staleId)).toMatchObject({ status: 'ERROR', error: 'ApprovalMismatch' });
    expect((await request('POST', `/bookings/${bookingId}/pay`, { approvalId: 3 }, traveller)).status).toBe(400);
    expect((await pay()).result).toEqual(started.result);
  });
});

describe('Accounts → Payments (Approvals: declaring a payment made directly)', () => {
  it('declares the payment paid on the approval the request answered, by the booking’s id, when the host grants it, bound to the payment as it stood', async () => {
    const host = await account('declare-approval-host-1@example.com', ['host']);
    const traveller = await account('declare-approval-traveller-1@example.com', ['traveller']);
    const listing = {
      title: 'A place',
      city: 'Porto',
      capacity: 2,
      nightlyPrice: 10000,
      cleaningFee: 2000,
      cancellationPolicy: 'flexible',
    };
    const listingId = (await command('POST', '/listings', listing, host)).result!.id as string;
    await command('POST', `/listings/${listingId}/publish`, undefined, host);
    const quoteId = (
      await command(
        'POST',
        '/quotes',
        { listingId, checkIn: '2027-10-12', checkOut: '2027-10-14', guests: 2 },
        traveller,
      )
    ).result!.id as string;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;

    type Payment = { status: string; amount: number; digest: string };
    const readPayment = async (token: string) =>
      (await (await request('GET', `/bookings/${bookingId}/payment`, undefined, token)).json()) as Payment;
    const due = await readPayment(host);
    expect(due).toMatchObject({ status: 'due', amount: 22000 });
    expect(due.digest).toMatch(/^[0-9a-f]{64}$/);
    expect((await readPayment(traveller)).digest).toBe(due.digest);
    const stranger = await account('declare-approval-stranger-1@example.com', ['traveller']);
    expect((await request('GET', `/bookings/${bookingId}/payment`, undefined, stranger)).status).toBe(404);

    const asked = await request(
      'POST',
      '/accounts/me/approvals',
      { operation: 'DeclarePaidDirectly', intentionId: bookingId, digest: due.digest, expiresAt: soon() },
      host,
    );
    expect(asked.status).toBe(201);
    const approvalId = ((await asked.json()) as { id: string }).id;
    const declare = (approval?: string) =>
      command('POST', `/bookings/${bookingId}/declare-paid`, approval ? { approvalId: approval } : undefined, host);
    expect(await declare(approvalId)).toMatchObject({ status: 'ERROR', error: 'ApprovalNotGranted' });
    await command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, host);
    const declared = await readPayment(host);
    expect(declared.status).toBe('declared');
    expect(declared.digest).not.toBe(due.digest);
    expect((await approvalsOf(host)).find(view => view.id === approvalId)).toMatchObject({ status: 'executed' });
    expect(await declare(approvalId)).toMatchObject({ status: 'ERROR', error: 'ApprovalAlreadyUsed' });
    expect((await request('POST', `/bookings/${bookingId}/declare-paid`, { approvalId: 3 }, host)).status).toBe(400);
  });
});
