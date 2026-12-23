import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host reads the tourist tax they collected per city in a month (ADR 42): the tax of the paid stays that check in that month, less
 * what was refunded of it, the cities in alphabetical order, only those with something collected. The application runs against a fake
 * of the provider, which answers the payments and the refunds it is asked for.
 */
const PROVIDER_KEY = 'sk_test_tourist_tax';
const WEBHOOK_SECRET = 'whsec_test_tourist_tax';

let provider: Server;
let providerUrl: string;
let counter: number;
/** The ids the fake gave last, so that a test names the provider's objects it was answered with. */
let last: { payment: string; refund: string };
let refundCalls: { payment: string; amount: number; reference: string }[];

beforeAll(async () => {
  counter = 0;
  refundCalls = [];
  last = { payment: '', refund: '' };
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const send = (status: number, body: unknown) =>
        response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) return send(401, { error: 'key' });

      const body = JSON.parse(raw) as { amount: number; reference: string; payment?: string };
      counter += 1;
      if (request.url === '/refunds') {
        refundCalls.push({ payment: body.payment as string, amount: body.amount, reference: body.reference });
        last.refund = `re_${counter}`;
        return send(201, {
          id: last.refund,
          payment: body.payment,
          amount: body.amount,
          reference: body.reference,
          status: 'pending',
        });
      }
      last.payment = `pay_${counter}`;
      return send(201, {
        id: last.payment,
        amount: body.amount,
        reference: body.reference,
        status: 'requires_payment',
        payUrl: `https://provider.test/pay/pay_${counter}`,
      });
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

/** A webhook as the provider sends it: its body as sent, and the signature the provider would put on it. */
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

/**
 * Waits until `done` holds of the condition's reading, or fails once 30 seconds have passed. The deadline is time, not a count of
 * reads, so a loaded test run (the whole suite at once) has as long as a quiet one to see the projection catch up.
 */
async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 30_000;
  let value = await read();
  while (!done(value) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 20));
    value = await read();
  }
  if (!done(value)) throw new Error('The condition never held');
  return value;
}

type CityTax = { city: string; collected: number };
const readTax = (month: string, token: string) =>
  request('GET', `/hosts/me/tourist-tax?month=${month}`, undefined, token);

const TODAY = new Date().toISOString().slice(0, 10);
const TOMORROW = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
const THIS_MONTH = TODAY.slice(0, 7);

describe('A host reads the tourist tax collected per city in a month (ADR 42)', () => {
  it('refuses an anonymous caller, a caller who is not a host, and a month that is not YYYY-MM', async () => {
    const traveller = await account('traveller-tourist-tax-refusals@example.com', ['traveller']);

    expect((await readTax(THIS_MONTH, '')).status).toBe(401);
    expect((await readTax(THIS_MONTH, traveller)).status).toBe(403);

    const host = await account('host-tourist-tax-refusals@example.com', ['host']);
    expect((await readTax('2031-13', host)).status).toBe(400);
  });

  it('lists what the provider confirmed for each city, less what was refunded, and nothing unpaid', async () => {
    const host = await account('host-tourist-tax-e2e@example.com', ['host']);
    const traveller = await account('traveller-tourist-tax-e2e@example.com', ['traveller']);

    const declared = async (city: string) => {
      const listingId = (
        await command(
          'POST',
          '/listings',
          {
            title: `A flat in ${city}`,
            city,
            capacity: 2,
            nightlyPrice: 10000,
            cleaningFee: 0,
            cancellationPolicy: 'flexible',
          },
          host,
        )
      ).result!.id as string;
      expect((await command('PUT', `/listings/${listingId}/tourist-tax`, { perGuestPerNight: 500 }, host)).status).toBe(
        'SUCCESS',
      );
      await command('POST', `/listings/${listingId}/publish`, undefined, host);
      return listingId;
    };
    const porto = await declared('Porto');
    const portoAgain = await declared('Porto');
    const braga = await declared('Braga');
    const lisbon = await declared('Lisbon');

    /** Books a stay of one night from today, and says the stay's total and payment back. */
    const book = async (listingId: string, guests: number) => {
      const quoteId = (
        await command('POST', '/quotes', { listingId, checkIn: TODAY, checkOut: TOMORROW, guests }, traveller)
      ).result!.id as string;
      const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
      const total = (
        (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller)).json()) as {
          total: number;
        }
      ).total;
      return { bookingId, total };
    };
    const pay = async (booked: { bookingId: string; total: number }) => {
      // Payments learns of a confirmed booking from its fact, after the booking is answered: its payment is due once it has.
      await waitFor(
        async () => (await request('GET', `/bookings/${booked.bookingId}/payment`, undefined, traveller)).status,
        status => status === 200,
      );
      expect((await command('POST', `/bookings/${booked.bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');
      const payment = last.payment;
      expect(
        await webhook({
          id: `evt_tourist_tax_${payment}`,
          type: 'payment.succeeded',
          created: 1,
          data: { id: payment, amount: booked.total, fee: 0, reference: booked.bookingId },
        }),
      ).toBe(200);
      return payment;
    };

    // Two guests, one night: 2 x 1 x 500 cents of tax in Porto. One guest in Braga: 500.
    const porto1 = await book(porto, 2);
    await pay(porto1);
    const braga1 = await book(braga, 1);
    await pay(braga1);

    // A stay in Porto that is paid, then cancelled: its tax is refunded in full, so it counts for nothing.
    const porto2 = await book(portoAgain, 2);
    const porto2Payment = await pay(porto2);

    // A stay in Lisbon that is never paid: nothing is collected for it.
    await book(lisbon, 1);

    const before = await waitFor(
      async () => (await (await readTax(THIS_MONTH, host)).json()) as CityTax[],
      cities => cities.length === 2 && cities[1]?.collected === 2000,
    );
    expect(before).toEqual([
      { city: 'Braga', currency: 'EUR', collected: 500 },
      { city: 'Porto', currency: 'EUR', collected: 2000 },
    ]);

    expect((await command('POST', `/bookings/${porto2.bookingId}/cancel`, undefined, traveller)).status).toBe(
      'SUCCESS',
    );
    const requested = refundCalls.length;
    await waitFor(
      async () => refundCalls.length,
      count => count > requested,
    );
    expect(refundCalls[refundCalls.length - 1]).toMatchObject({ payment: porto2Payment, amount: 1000 });
    expect(
      await webhook({
        id: 'evt_tourist_tax_refund_cancel',
        type: 'refund.succeeded',
        created: 2,
        data: { id: last.refund, payment: porto2Payment, amount: 1000, reference: porto2.bookingId },
      }),
    ).toBe(200);

    const after = await waitFor(
      async () => (await (await readTax(THIS_MONTH, host)).json()) as CityTax[],
      cities => cities.length === 2 && cities[1]?.collected === 1000,
    );
    expect(after).toEqual([
      { city: 'Braga', currency: 'EUR', collected: 500 },
      { city: 'Porto', currency: 'EUR', collected: 1000 },
    ]);

    // Another month has nothing collected of these stays, and is an empty list.
    const other = await readTax('2000-01', host);
    expect(other.status).toBe(200);
    expect(await other.json()).toEqual([]);
  }, 60000);
});
