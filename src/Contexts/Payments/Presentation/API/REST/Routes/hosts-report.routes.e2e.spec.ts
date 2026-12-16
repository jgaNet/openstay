import { createHmac, randomUUID } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * An administrator reads the yearly report on hosts (feature 94, ADR 93): one row per host, country and currency, for the bookings whose
 * check-in falls in the year, paid through the provider and not refunded in full. The provider is a fake that takes every payment.
 */
const PROVIDER_KEY = 'sk_test_hosts_report';
const WEBHOOK_SECRET = 'whsec_hosts_report_test';
const ADMIN = 'hosts-report-admin-e2e@example.com';
const YEAR = '2027';
const YEAR_SECONDS = 365 * 24 * 60 * 60;

let provider: Server;
let providerUrl: string;
/** Every payment the provider was asked for, with the reference it was sent and the amount it asks. */
let asked: { id: string; reference: string; amount: number }[];

beforeAll(async () => {
  asked = [];
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) {
        response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"key"}');
        return;
      }
      const body = JSON.parse(raw) as { amount: number; reference: string };
      const id = `pay_hosts_report_${asked.length + 1}`;
      asked.push({ id, reference: body.reference, amount: body.amount });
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
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: ADMIN,
    clockOffsetDays: 0,
    paymentTtlSeconds: YEAR_SECONDS,
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
    paymentWebhookSecret: WEBHOOK_SECRET,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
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

async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

/** A webhook of the provider, signed as the provider signs it (request 26). */
function webhook(type: string, data: Record<string, unknown>) {
  const raw = JSON.stringify({ id: `evt_${randomUUID()}`, type, created: Math.floor(Date.now() / 1000), data });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', WEBHOOK_SECRET).update(`${t}.${raw}`).digest('hex');
  return fetch(`${api}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${v1}` },
    body: raw,
  });
}

/** The provider's payment for the one thing whose reference names `key`, polled until the provider has been asked for it. */
async function providerPaymentFor(key: string): Promise<{ id: string; amount: number; reference: string }> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const found = asked.find(each => each.reference.includes(key));
    if (found) return found;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error(`The provider was never asked for ${key}`);
}

type Row = {
  hostId: string;
  country: string;
  currency: string;
  bookings: number;
  nights: number;
  paid: number;
  fees: number;
  reportable: boolean;
};

const reportOf = async (query: string, token: string) =>
  request('GET', `/admin/hosts-report${query}`, undefined, token);

describe('Accounts → Payments: the administrator Accounts makes is the one the report reads', () => {
  it('keeps the id the creation of the account answered, and reads the report as that same account', async () => {
    // Runs first: the administrator is created here, so the creation answers its id.
    const accepted = await request('POST', '/accounts', {
      email: administrators.address(ADMIN),
      password: 'a-long-password',
      roles: ['traveller'],
    });
    const created = await settled(((await accepted.json()) as { operationId: string }).operationId);
    const createdId = created.result as unknown as string;

    await administrators.listed(ADMIN);
    const login = await request('POST', '/accounts/login', { email: ADMIN, password: 'a-long-password' });
    const token = ((await login.json()) as { token: string }).token;
    const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
    expect(me.id).toBe(createdId);

    // Payments asks Accounts, by that id, whether the caller is an administrator: it is, so the report is answered.
    expect((await reportOf(`?year=${YEAR}`, token)).status).toBe(200);
  });
});

describe('An administrator reads the yearly report on hosts (feature 94)', () => {
  it('answers 401 without a sign-in, 403 to anyone who is not an administrator, and 400 for a year that is not four digits', async () => {
    const traveller = await account('hosts-report-traveller-e2e@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);

    expect((await request('GET', `/admin/hosts-report?year=${YEAR}`)).status).toBe(401);
    expect((await reportOf(`?year=${YEAR}`, traveller.token)).status).toBe(403);
    expect((await reportOf('?year=27', admin.token)).status).toBe(400);
    expect((await reportOf('?year=20277', admin.token)).status).toBe(400);
    expect((await reportOf('?year=20x7', admin.token)).status).toBe(400);
    expect((await reportOf('', admin.token)).status).toBe(400);
  });

  it('reads an empty list in a year with no stay', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const res = await reportOf('?year=2001', admin.token);

    expect(res.status).toBe(200);
    expect((await res.json()) as Row[]).toEqual([]);
  });

  it('counts the stays paid through the provider in the year, and nothing declared, unpaid or failed', async () => {
    const host = await account('hosts-report-host-e2e@example.com', ['host']);
    const traveller = await account('hosts-report-guest-e2e@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);

    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A flat for the yearly report',
          city: 'Lisbon',
          capacity: 2,
          nightlyPrice: 9000,
          cleaningFee: 1000,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id as string;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);

    const book = async (checkIn: string, checkOut: string): Promise<{ id: string; total: number }> => {
      const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, traveller.token))
        .result!.id as string;
      const id = (await command('POST', '/bookings', { quoteId }, traveller.token)).result!.id as string;
      const booking = (await (await request('GET', `/bookings/${id}`, undefined, traveller.token)).json()) as {
        total: number;
      };
      return { id, total: booking.total };
    };

    // Paid through the provider, two nights, with a fee of 600 the provider keeps: counted.
    const paid = await book(`${YEAR}-03-10`, `${YEAR}-03-12`);
    expect((await command('POST', `/bookings/${paid.id}/pay`, undefined, traveller.token)).status).toBe('SUCCESS');
    const paidAt = await providerPaymentFor(paid.id);
    expect(
      (await webhook('payment.succeeded', { id: paidAt.id, reference: paidAt.reference, amount: paid.total, fee: 600 }))
        .status,
    ).toBe(200);

    // Declared paid by the host: counts nothing.
    const declared = await book(`${YEAR}-04-02`, `${YEAR}-04-04`);
    expect((await command('POST', `/bookings/${declared.id}/declare-paid`, undefined, host.token)).status).toBe(
      'SUCCESS',
    );

    // A payment that fails: counts nothing.
    const failed = await book(`${YEAR}-05-20`, `${YEAR}-05-22`);
    expect((await command('POST', `/bookings/${failed.id}/pay`, undefined, traveller.token)).status).toBe('SUCCESS');
    const failedAt = await providerPaymentFor(failed.id);
    expect(
      (await webhook('payment.failed', { id: failedAt.id, reference: failedAt.reference, reason: 'declined' })).status,
    ).toBe(200);

    const res = await reportOf(`?year=${YEAR}`, admin.token);
    expect(res.status).toBe(200);
    expect((await res.json()) as Row[]).toEqual([
      {
        hostId: host.id,
        country: 'FR',
        currency: 'EUR',
        bookings: 1,
        nights: 2,
        paid: paid.total,
        fees: 600,
        reportable: false,
      },
    ]);
  });
});

/** A published listing of a host, with the country, or the currency, given; the euro and France when none is. */
async function publishedListing(host: string, extra: Record<string, unknown>): Promise<string> {
  const drafted = await command(
    'POST',
    '/listings',
    {
      title: 'A flat for the yearly report',
      city: 'Lisbon',
      capacity: 2,
      nightlyPrice: 9000,
      cleaningFee: 1000,
      cancellationPolicy: 'flexible',
      ...extra,
    },
    host,
  );
  const id = drafted.result!.id as string;
  await command('POST', `/listings/${id}/publish`, undefined, host);
  return id;
}

/** A booking of a traveller at a listing, paid through the provider and confirmed by its webhook; its id and what was paid. */
async function paidStay(
  listingId: string,
  traveller: string,
  checkIn: string,
  checkOut: string,
): Promise<{ id: string; total: number }> {
  const quoteId = (await command('POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, traveller)).result!
    .id as string;
  const id = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
  const booking = (await (await request('GET', `/bookings/${id}`, undefined, traveller)).json()) as { total: number };
  expect((await command('POST', `/bookings/${id}/pay`, undefined, traveller)).status).toBe('SUCCESS');
  const paidAt = await providerPaymentFor(id);
  expect(
    (await webhook('payment.succeeded', { id: paidAt.id, reference: paidAt.reference, amount: booking.total, fee: 0 }))
      .status,
  ).toBe(200);
  return { id, total: booking.total };
}

describe('Booking → Payments: the stays a booking makes are the nights the report counts', () => {
  it('keeps the id of the booking the request made, and counts its nights for the host that let the listing', async () => {
    const host = await account('hosts-report-nights-host-e2e@example.com', ['host']);
    const traveller = await account('hosts-report-nights-guest-e2e@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host.token, {});

    const stay = await paidStay(listingId, traveller.token, `${YEAR}-03-02`, `${YEAR}-03-05`);
    expect(stay.id).toEqual(expect.any(String));

    const rows = (await (await reportOf(`?year=${YEAR}`, admin.token)).json()) as Row[];
    const mine = rows.filter(row => row.hostId === host.id);
    expect(mine).toEqual([
      {
        hostId: host.id,
        country: 'FR',
        currency: 'EUR',
        bookings: 1,
        nights: 3,
        paid: stay.total,
        fees: 0,
        reportable: false,
      },
    ]);
  });
});

describe('Listings → Payments: the country a host set is the country the report gives', () => {
  it('keeps the id of the listing the host created, and counts its stays in the country it was given', async () => {
    const host = await account('hosts-report-country-host-e2e@example.com', ['host']);
    const traveller = await account('hosts-report-country-guest-e2e@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host.token, { country: 'PT' });

    await paidStay(listingId, traveller.token, `${YEAR}-03-10`, `${YEAR}-03-12`);

    const rows = (await (await reportOf(`?year=${YEAR}`, admin.token)).json()) as Row[];
    expect(rows.filter(row => row.hostId === host.id).map(row => row.country)).toEqual(['PT']);
  });
});

describe('Pricing → Payments: the rates an administrator sets turn yen into euros for the report', () => {
  it('makes a host reportable on 2,000 euros of yen at the rate set, and not once the rates are gone', async () => {
    const host = await account('hosts-report-rates-host-e2e@example.com', ['host']);
    const traveller = await account('hosts-report-rates-guest-e2e@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await publishedListing(host.token, { currency: 'JPY', nightlyPrice: 320000, cleaningFee: 1000 });
    const stay = await paidStay(listingId, traveller.token, `${YEAR}-06-02`, `${YEAR}-06-03`);

    // No rate set: the yen count nothing towards the euros, and one booking is far from 30.
    expect((await request('PUT', '/admin/rates', { base: 'EUR', rates: {} }, admin.token)).status).toBe(200);
    const without = ((await (await reportOf(`?year=${YEAR}`, admin.token)).json()) as Row[]).filter(
      row => row.hostId === host.id,
    );
    expect(without).toEqual([
      {
        hostId: host.id,
        country: 'FR',
        currency: 'JPY',
        bookings: 1,
        nights: 1,
        paid: stay.total,
        fees: 0,
        reportable: false,
      },
    ]);

    // ¥320 000 at 160 is 2,000 euros: the host is reportable.
    expect((await request('PUT', '/admin/rates', { base: 'EUR', rates: { JPY: 160 } }, admin.token)).status).toBe(200);
    const withRate = ((await (await reportOf(`?year=${YEAR}`, admin.token)).json()) as Row[]).filter(
      row => row.hostId === host.id,
    );
    expect(stay.total).toBeGreaterThanOrEqual(320_000);
    expect(withRate.map(row => row.reportable)).toEqual([true]);
  });
});
