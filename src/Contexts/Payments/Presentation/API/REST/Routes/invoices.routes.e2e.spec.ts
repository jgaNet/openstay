import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The host's invoice to the traveller (traveller invoices, ADR 149): the traveller of a paid stay asks for it, addressed to whom they
 * say; it waits for a host who has not declared their invoicing details, and is issued in the host's sequence once they have, with a
 * credit note for a refund that succeeded. The traveller corrects to whom it is addressed: in place while it waits, by a credit note and
 * a new invoice once issued. The application runs against a fake of the provider, which takes every payment and refund.
 */
const PROVIDER_KEY = 'sk_test_invoices';
const WEBHOOK_SECRET = 'whsec_test_invoices';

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

type Settled = { status: string; result?: Record<string, unknown>; error?: string };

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

type Booking = { status: string; total: number; payment: { status: string; refunded: number } | null };
const readBooking = async (bookingId: string, token: string): Promise<Booking> =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as Booking;

/** Waits until `done` holds of the condition's reading, or fails once the time runs out. */
async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let attempt = 0; attempt < 400 && !done(value); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 20));
    value = await read();
  }
  if (!done(value)) throw new Error('The condition never held');
  return value;
}

type Invoice = {
  status: string;
  number: string | null;
  seller: { name: string; vatMention: string } | null;
  billedTo: { kind: string; name: string };
  lines: { label: string; amount: number }[];
  total: number;
  creditNotes: { number: string | null; status: string; total: number; creditedNumber: string | null }[];
  replaced: { number: string; replacedByNumber: string; billedTo: { name: string } }[];
};
const readInvoice = async (bookingId: string, token?: string) =>
  request('GET', `/bookings/${bookingId}/invoice`, undefined, token);

describe("The host's invoice to the traveller (ADR 149)", () => {
  it("waits for the host's details, is issued in their sequence with a credit note for a refund, and is read by its parties only", async () => {
    const host = await account('host-invoices-e2e@example.com', ['host']);
    const traveller = await account('traveller-invoices-e2e@example.com', ['traveller']);
    const stranger = await account('stranger-invoices-e2e@example.com', ['traveller']);

    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A cabin in the woods',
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
    const booked = await readBooking(bookingId, traveller);

    const billedTo = { kind: 'company', name: 'Acme SAS', address: '1 avenue de la Gare, Lyon', vatNumber: 'FR00123' };

    // Asked for before it is paid, the invoice is refused by name; the body's shape alone is the transport's.
    const unpaid = await command('POST', `/bookings/${bookingId}/invoice`, { billedTo }, traveller);
    expect(unpaid).toMatchObject({ status: 'ERROR', error: 'StayNotPaid' });
    expect(
      (await request('POST', `/bookings/${bookingId}/invoice`, { billedTo: { kind: 'person' } }, traveller)).status,
    ).toBe(400);
    expect((await request('POST', `/bookings/${bookingId}/invoice`, { billedTo })).status).toBe(401);

    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');
    expect(
      await webhook({
        id: 'evt_invoices_pay_1',
        type: 'payment.succeeded',
        created: 1,
        data: { id: 'pay_1', amount: booked.total, reference: bookingId, status: 'succeeded', fee: 360 },
      }),
    ).toBe(200);
    await waitFor(
      () => readBooking(bookingId, traveller),
      paid => paid.payment?.status === 'paid',
    );

    // Only the traveller of the stay asks for it, addressed to someone the domain accepts.
    expect(await command('POST', `/bookings/${bookingId}/invoice`, { billedTo }, stranger)).toMatchObject({
      status: 'ERROR',
      error: 'NotTheStayTraveller',
    });
    expect(
      await command('POST', `/bookings/${bookingId}/invoice`, { billedTo: { ...billedTo, kind: 'cat' } }, traveller),
    ).toMatchObject({ status: 'ERROR', error: 'InvalidInvoiceAddressee' });

    // The host has declared no details: the invoice waits for them.
    const asked = await command('POST', `/bookings/${bookingId}/invoice`, { billedTo }, traveller);
    expect(asked).toMatchObject({ status: 'SUCCESS', result: { status: 'awaiting-host', number: null } });
    expect(await command('POST', `/bookings/${bookingId}/invoice`, { billedTo }, traveller)).toMatchObject({
      status: 'ERROR',
      error: 'InvoiceAlreadyRequested',
    });

    // While it waits it has no number: the traveller corrects whom it is addressed to in place.
    const corrected = { ...billedTo, name: 'Acme Group SAS' };
    expect(
      await command('POST', `/bookings/${bookingId}/invoice/correction`, { billedTo: corrected }, stranger),
    ).toMatchObject({ status: 'ERROR', error: 'NotTheStayTraveller' });
    expect(
      await command('POST', `/bookings/${bookingId}/invoice/correction`, { billedTo: corrected }, traveller),
    ).toMatchObject({ status: 'SUCCESS', result: { status: 'awaiting-host', number: null } });
    const waiting = (await (await readInvoice(bookingId, traveller)).json()) as Invoice;
    expect(waiting).toMatchObject({ billedTo: { name: 'Acme Group SAS' }, replaced: [] });
    expect(waiting).toMatchObject({ status: 'awaiting-host', number: null, seller: null, total: booked.total });
    expect(waiting.lines.reduce((sum, line) => sum + line.amount, 0)).toBe(booked.total);

    // A refund that succeeds while the invoice waits is a credit note that waits with it.
    expect(
      (await command('POST', `/bookings/${bookingId}/refunds`, { amount: 2500, reason: 'Broken shower' }, host)).status,
    ).toBe('SUCCESS');
    await waitFor(
      async () => refundCalls.filter(call => call.reference === bookingId),
      calls => calls.length >= 1,
    );
    expect(
      await webhook({
        id: 'evt_invoices_re_1',
        type: 'refund.succeeded',
        created: 2,
        data: { id: 're_1', payment: 'pay_1', amount: 2500, reference: bookingId, status: 'succeeded' },
      }),
    ).toBe(200);
    await waitFor(
      async () => (await (await readInvoice(bookingId, traveller)).json()) as Invoice,
      invoice => invoice.creditNotes.length === 1,
    );

    // The host declares their details: the invoice, then its credit note, are issued in their sequence for the year.
    expect(await (await request('GET', '/hosts/me/invoicing-details', undefined, host)).json()).toMatchObject({
      declared: false,
      vatMention: 'TVA non applicable',
    });
    expect((await request('GET', '/hosts/me/invoicing-details', undefined, traveller)).status).toBe(403);
    expect(await command('PUT', '/hosts/me/invoicing-details', { name: '', address: 'Porto' }, host)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidInvoicingDetails',
    });
    expect(
      (await command('PUT', '/hosts/me/invoicing-details', { name: 'Camille Martin', address: '3 rua X, Porto' }, host))
        .status,
    ).toBe('SUCCESS');

    const year = new Date().getUTCFullYear();
    const issued = await waitFor(
      async () => (await (await readInvoice(bookingId, traveller)).json()) as Invoice,
      invoice => invoice.status === 'issued' && invoice.creditNotes[0]?.status === 'issued',
    );
    expect(issued).toMatchObject({
      number: `${year}-0001`,
      seller: { name: 'Camille Martin', vatMention: 'TVA non applicable' },
      billedTo: { kind: 'company', name: 'Acme Group SAS' },
      total: booked.total,
      creditNotes: [{ number: `${year}-0002`, total: 2500, creditedNumber: `${year}-0001` }],
    });

    // The host reads it and lists what was issued in their name; a stranger does not find it.
    expect((await readInvoice(bookingId, host)).status).toBe(200);
    expect((await readInvoice(bookingId, stranger)).status).toBe(404);
    expect((await readInvoice(bookingId)).status).toBe(401);
    const listed = (await (await request('GET', '/hosts/me/invoices', undefined, host)).json()) as Invoice[];
    expect(listed.map(each => each.number)).toEqual([`${year}-0002`, `${year}-0001`]);
  });

  it('is issued at once for a host who declared their details, and a refund after it is a credit note issued at once', async () => {
    const host = await account('host2-invoices-e2e@example.com', ['host']);
    const traveller = await account('traveller2-invoices-e2e@example.com', ['traveller']);
    expect(
      (
        await command(
          'PUT',
          '/hosts/me/invoicing-details',
          { name: 'Gîte du Lac SARL', address: 'Annecy', vatNumber: 'FR99', vatMention: 'TVA incluse' },
          host,
        )
      ).status,
    ).toBe('SUCCESS');

    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A lake house',
          city: 'Annecy',
          capacity: 2,
          nightlyPrice: 8000,
          cleaningFee: 0,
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
        { listingId, checkIn: '2027-12-02', checkOut: '2027-12-04', guests: 1 },
        traveller,
      )
    ).result!.id as string;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
    const booked = await readBooking(bookingId, traveller);
    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');
    const paymentId = `pay_${providerPayments}`;
    expect(
      await webhook({
        id: 'evt_invoices_pay_2',
        type: 'payment.succeeded',
        created: 3,
        data: { id: paymentId, amount: booked.total, reference: bookingId, status: 'succeeded', fee: 200 },
      }),
    ).toBe(200);
    await waitFor(
      () => readBooking(bookingId, traveller),
      paid => paid.payment?.status === 'paid',
    );

    const year = new Date().getUTCFullYear();
    const alex = { kind: 'person', name: 'Alex Doe', address: '9 Baker Street, London' };
    expect(
      await command('POST', `/bookings/${bookingId}/invoice/correction`, { billedTo: alex }, traveller),
    ).toMatchObject({ status: 'ERROR', error: 'NoInvoiceToCorrect' });
    const asked = await command('POST', `/bookings/${bookingId}/invoice`, { billedTo: alex }, traveller);
    expect(asked).toMatchObject({ status: 'SUCCESS', result: { status: 'issued', number: `${year}-0001` } });
    expect(await (await readInvoice(bookingId, traveller)).json()).toMatchObject({
      seller: { name: 'Gîte du Lac SARL', vatNumber: 'FR99', vatMention: 'TVA incluse' },
      billedTo: { kind: 'person', name: 'Alex Doe', vatNumber: null },
      creditNotes: [],
    });

    expect(
      (await command('POST', `/bookings/${bookingId}/refunds`, { amount: 1000, reason: 'A late arrival' }, host))
        .status,
    ).toBe('SUCCESS');
    const refund = await waitFor(
      async () => refundCalls.filter(call => call.reference === bookingId),
      calls => calls.length >= 1,
    );
    expect(
      await webhook({
        id: 'evt_invoices_re_2',
        type: 'refund.succeeded',
        created: 4,
        data: {
          id: `re_${providerRefunds}`,
          payment: refund[0].payment,
          amount: 1000,
          reference: bookingId,
          status: 'succeeded',
        },
      }),
    ).toBe(200);
    const credited = await waitFor(
      async () => (await (await readInvoice(bookingId, traveller)).json()) as Invoice,
      invoice => invoice.creditNotes.length === 1,
    );
    expect(credited.creditNotes[0]).toMatchObject({
      status: 'issued',
      number: `${year}-0002`,
      total: 1000,
      creditedNumber: `${year}-0001`,
    });

    // Issued, it never changes: a credit note cancels what is left of it and a new invoice, addressed anew, replaces it.
    const company = {
      kind: 'company',
      name: 'Doe Consulting Ltd',
      address: '9 Baker Street, London',
      vatNumber: 'GB1',
    };
    const correction = await command(
      'POST',
      `/bookings/${bookingId}/invoice/correction`,
      { billedTo: company },
      traveller,
    );
    expect(correction).toMatchObject({ status: 'SUCCESS', result: { status: 'issued', number: `${year}-0004` } });
    const replaced = (await (await readInvoice(bookingId, traveller)).json()) as Invoice & { replacesNumber: string };
    expect(replaced).toMatchObject({
      number: `${year}-0004`,
      replacesNumber: `${year}-0001`,
      billedTo: { kind: 'company', name: 'Doe Consulting Ltd', vatNumber: 'GB1' },
      total: booked.total - 1000,
      lines: [{ label: 'Stay', amount: booked.total - 1000 }],
      creditNotes: [
        { number: `${year}-0002`, total: 1000, creditedNumber: `${year}-0001` },
        { number: `${year}-0003`, total: booked.total - 1000, creditedNumber: `${year}-0001` },
      ],
      replaced: [{ number: `${year}-0001`, replacedByNumber: `${year}-0004`, billedTo: { name: 'Alex Doe' } }],
    });
    expect(
      await command(
        'POST',
        `/bookings/${bookingId}/invoice/correction`,
        { billedTo: { ...company, kind: 'cat' } },
        traveller,
      ),
    ).toMatchObject({ status: 'ERROR', error: 'InvalidInvoiceAddressee' });
    expect((await request('POST', `/bookings/${bookingId}/invoice/correction`, { billedTo: company })).status).toBe(
      401,
    );
  });
});
