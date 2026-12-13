import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host declares a booking paid directly (ADR 40): only the host or a manager of the listing may, the payment reads `declared` and
 * never `verified`, the provider is never asked for it, a traveller cannot pay it through Port Ouvert, and a cancellation refunds nothing
 * through the provider. The application runs against a fake of the provider, which takes every payment it is asked for.
 */
const PROVIDER_KEY = 'sk_test_declare_paid';
const WEBHOOK_SECRET = 'whsec_test_declare_paid';

let provider: Server;
let providerUrl: string;
let providerPayments: number;
let providerRefunds: number;
let refundCalls: { payment: string; amount: number; reference: string }[];

beforeAll(async () => {
  providerPayments = 0;
  providerRefunds = 0;
  refundCalls = [];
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
        refundCalls.push({ payment: body.payment as string, amount: body.amount, reference: body.reference });
        providerRefunds += 1;
        const id = `re_${providerRefunds}`;
        response.writeHead(201, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            id,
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

type Settled = { status: string; result?: Record<string, unknown> };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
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

type Booking = { status: string; total: number; payment: { status: string; refunded: number } | null };
const readBooking = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;

type Refund = { id: string; amount: number; reason: string | null; by: string | null; status: string; at: string };
const readRefunds = async (bookingId: string, token: string): Promise<Refund[]> =>
  (await (await request('GET', `/bookings/${bookingId}/refunds`, undefined, token)).json()) as Refund[];

describe('A host declares a booking paid directly (ADR 40)', () => {
  it('reads the payment as declared and never verified, asks the provider for nothing, and refunds nothing on a cancellation', async () => {
    const host = await account('host-declare-paid-e2e@example.com', ['host']);
    const traveller = await account('traveller-declare-paid-e2e@example.com', ['traveller']);
    const stranger = await account('stranger-declare-paid-e2e@example.com', ['traveller']);

    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A farm by the lake',
          city: 'Lisbon',
          capacity: 2,
          nightlyPrice: 9000,
          cleaningFee: 1000,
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
        { listingId, checkIn: '2027-10-02', checkOut: '2027-10-04', guests: 2 },
        traveller,
      )
    ).result!.id as string;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
    expect((await readBooking(bookingId, traveller)).payment).toMatchObject({ status: 'due' });

    // Only the host, or a manager of the listing's organisation, declares: not a stranger, and not the traveller.
    expect((await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, stranger)).status).toBe('ERROR');
    expect((await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, traveller)).status).toBe('ERROR');

    const asked = providerPayments;
    const declared = await command('POST', `/bookings/${bookingId}/declare-paid`, undefined, host);
    expect(declared.status).toBe('SUCCESS');

    const read = await readBooking(bookingId, traveller);
    expect(read.status).toBe('confirmed');
    expect(read.payment).toMatchObject({ status: 'declared', verified: false, fee: 0, refunded: 0 });

    // The traveller cannot pay it through Port Ouvert: the provider is not asked for a payment of it.
    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('ERROR');
    expect(providerPayments).toBe(asked);

    // A host refund needs a paid payment: a declared one is never refunded through Port Ouvert.
    expect(
      (await command('POST', `/bookings/${bookingId}/refunds`, { amount: 1000, reason: 'Cash given back' }, host))
        .status,
    ).toBe('ERROR');

    // A cancellation of a declared booking owes nothing through the provider.
    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe('SUCCESS');
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(await readRefunds(bookingId, traveller)).toEqual([]);
    expect(refundCalls.filter(call => call.reference === bookingId)).toEqual([]);
    expect((await readBooking(bookingId, traveller)).payment).toMatchObject({ status: 'declared', verified: false });
  });
});
