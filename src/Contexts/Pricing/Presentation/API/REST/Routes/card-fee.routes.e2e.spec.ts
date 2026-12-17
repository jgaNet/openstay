import { createHmac, randomUUID } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let bareAdministrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * The card fee, passed on to the traveller where an administrator says the law allows it (feature 90, ADR 89). The provider is a fake
 * that plays the schedule of request 90: 1.4 % of the amount, rounded half up, plus 25 (40 in yen), and takes every payment.
 */
const PROVIDER_KEY = 'sk_test_card_fee';
const WEBHOOK_SECRET = 'whsec_card_fee_test';
const ADMIN = 'card-fee-admin-e2e@example.com';
const MONTH = new Date().toISOString().slice(0, 7);
const YEAR_SECONDS = 365 * 24 * 60 * 60;

/** The provider's schedule. */
const feeOf = (amount: number, currency: string) =>
  Math.floor((amount * 14 + 500) / 1000) + (currency === 'JPY' ? 40 : 25);

let provider: Server;
let providerUrl: string;
let asked: { id: string; reference: string; amount: number }[];
/** Every schedule question the provider was asked. */
let fees: { amount: number; currency: string }[];

beforeAll(async () => {
  asked = [];
  fees = [];
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) {
        response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"key"}');
        return;
      }
      const url = new URL(request.url ?? '/', 'http://provider.test');
      if (request.method === 'GET' && url.pathname === '/fees') {
        const amount = Number(url.searchParams.get('amount'));
        const currency = url.searchParams.get('currency') ?? 'EUR';
        fees.push({ amount, currency });
        response
          .writeHead(200, { 'content-type': 'application/json' })
          .end(JSON.stringify({ fee: feeOf(amount, currency) }));
        return;
      }
      if (request.method === 'POST' && url.pathname === '/payments') {
        const body = JSON.parse(raw) as { amount: number; reference: string };
        const id = `pay_cardfee_${asked.length + 1}`;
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
        return;
      }
      response.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"unknown"}');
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
let bare: FastifyApplication;
let bareApi: string;

beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: ADMIN,
    paymentTtlSeconds: YEAR_SECONDS,
    paymentProviderUrl: providerUrl,
    paymentProviderKey: PROVIDER_KEY,
    paymentWebhookSecret: WEBHOOK_SECRET,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  // A server with no provider at all.
  const bareDatabaseUrl = await createEphemeralUrl();
  bare = await createApplication({ databaseUrl: bareDatabaseUrl, adminEmails: ADMIN });
  bareAdministrators = administratorSignUp(bareDatabaseUrl, ADMIN);
  await bare.start(0);
  bareApi = `${bare.address}/${bare.apiPrefix}`;
});
afterAll(async () => {
  await app.stop();
  await bare.stop();
});

type Api = { url: () => string };
const onMain: Api = { url: () => api };
const onBare: Api = { url: () => bareApi };

const request = (method: string, path: string, body?: unknown, token?: string, on: Api = onMain) =>
  fetch(`${on.url()}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; result?: Record<string, unknown>; error?: unknown };

async function settled(operationId: string, token?: string, on: Api = onMain): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${on.url()}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string, on: Api = onMain): Promise<Settled> {
  const accepted = await request(method, path, body, token, on);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token, on);
}

async function account(email: string, roles: string[], on: Api = onMain): Promise<string> {
  const listing = on === onBare ? bareAdministrators : administrators;
  const accepted = await request(
    'POST',
    '/accounts',
    { email: listing.address(email), password: 'a-long-password', roles },
    undefined,
    on,
  );
  await settled(((await accepted.json()) as { operationId: string }).operationId, undefined, on);
  await listing.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' }, undefined, on);
  return ((await login.json()) as { token: string }).token;
}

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

async function providerPaymentFor(key: string) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const found = asked.find(each => each.reference.includes(key));
    if (found) return found;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error(`The provider was never asked for ${key}`);
}

type Line = { label: string; for: string; amount: number };
type Quote = { lines: Line[]; total: number };

/** A listing at 90.00 a night with a 10.00 cleaning fee, in `country`: one night costs 100.00 before any card fee. */
async function listingIn(host: string, country: string, on: Api = onMain, currency = 'EUR'): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: `A flat in ${country}`,
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: currency === 'JPY' ? 9000 : 9000,
        cleaningFee: 1000,
        cancellationPolicy: 'flexible',
        country,
        currency,
      },
      host,
      on,
    )
  ).result!.id as string;
  await command('POST', `/listings/${id}/publish`, undefined, host, on);
  return id;
}

async function quoteFor(listingId: string, traveller: string, on: Api = onMain, day = '2027-10-10') {
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  return command('POST', '/quotes', { listingId, checkIn: day, checkOut: next, guests: 1 }, traveller, on);
}

const readQuote = async (id: string, token: string, on: Api = onMain) =>
  (await (await request('GET', `/quotes/${id}`, undefined, token, on)).json()) as Quote;

/** The list is set at once: 200 with the list, or a refusal named by its rule. */
async function setCountries(
  countries: unknown,
  token: string,
  on: Api = onMain,
): Promise<{ status: number; body: { error?: string } }> {
  const res = await request('PUT', '/admin/fee-pass-through', { countries }, token, on);
  return { status: res.status, body: await res.json() };
}

describe('Accounts → Regulations: the administrator Accounts makes is the one who sets the countries', () => {
  it('sets, replaces and reads the countries as the account the sign-up answered, and refuses everyone else', async () => {
    const traveller = await account('card-fee-traveller-0@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);

    expect((await request('PUT', '/admin/fee-pass-through', { countries: ['DE'] })).status).toBe(401);
    expect((await request('PUT', '/admin/fee-pass-through', { countries: ['DE'] }, traveller)).status).toBe(403);
    expect((await request('GET', '/admin/fee-pass-through')).status).toBe(401);
    expect((await request('GET', '/admin/fee-pass-through', undefined, traveller)).status).toBe(403);
    expect((await request('PUT', '/admin/fee-pass-through', {}, admin)).status).toBe(400);
    expect((await request('PUT', '/admin/fee-pass-through', { countries: 'DE' }, admin)).status).toBe(400);

    const empty = await request('GET', '/admin/fee-pass-through', undefined, admin);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ countries: [] });

    expect((await setCountries(['US', 'DE', 'DE'], admin)).status).toBe(200);
    expect(await (await request('GET', '/admin/fee-pass-through', undefined, admin)).json()).toEqual({
      countries: ['DE', 'US'],
    });
    expect((await setCountries(['JP'], admin)).status).toBe(200);
    expect(await (await request('GET', '/admin/fee-pass-through', undefined, admin)).json()).toEqual({
      countries: ['JP'],
    });
    expect((await setCountries([], admin)).status).toBe(200);
    expect(await (await request('GET', '/admin/fee-pass-through', undefined, admin)).json()).toEqual({ countries: [] });
  });

  it('refuses a country that is not listed as the operation’s error, named by the rule, and keeps the list', async () => {
    const admin = await account(ADMIN, ['traveller']);
    await setCountries(['ES'], admin);

    for (const countries of [['XX'], ['de'], ['FR', 'ZZ']]) {
      const refused = await setCountries(countries, admin);
      expect(refused.status).toBe(422);
      expect(refused.body.error).toBe('InvalidPassThroughCountry');
    }
    expect(await (await request('GET', '/admin/fee-pass-through', undefined, admin)).json()).toEqual({
      countries: ['ES'],
    });
    await setCountries([], admin);
  });
});

describe('Regulations → Backoffice: each setting of the list is an entry of the audit log', () => {
  it('writes an entry per setting, found by the subject fee-pass-through, with the administrator and no note', async () => {
    const admin = await account(ADMIN, ['traveller']);
    await setCountries(['AT'], admin);
    await setCountries(['AT', 'BE'], admin);

    type Entry = { id: string; at: string; adminId: string; action: string; subjectId: string; note: string | null };
    let entries: Entry[] = [];
    for (
      let attempt = 0;
      attempt < 400 && entries.filter(e => e.action === 'fee-pass-through-set').length < 2;
      attempt++
    ) {
      entries = (await (
        await request('GET', '/admin/audit?subjectId=fee-pass-through', undefined, admin)
      ).json()) as Entry[];
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const mine = entries.filter(each => each.action === 'fee-pass-through-set');
    expect(mine.length).toBeGreaterThanOrEqual(2);
    expect(mine[0]).toMatchObject({ subjectId: 'fee-pass-through', note: null });
    const me = (await (await request('GET', '/accounts/me', undefined, admin)).json()) as { id: string };
    expect(mine[0].adminId).toBe(me.id);
    await setCountries([], admin);
  });
});

describe('Regulations → Pricing and Payments → Pricing: a quote carries the card fee where the list says so', () => {
  it('names the provider’s fee on the whole payment as a line of the quote, inside the total: 167 on 10,000', async () => {
    const host = await account('card-fee-host-1@example.com', ['host']);
    const traveller = await account('card-fee-traveller-1@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const german = await listingIn(host, 'DE');
    const french = await listingIn(host, 'FR');

    // Until the list is set, nothing changes.
    const before = await readQuote((await quoteFor(german, traveller)).result!.id as string, traveller);
    expect(before.lines.map(line => line.label)).not.toContain('cardFee');
    expect(before.total).toBe(10000);

    await setCountries(['DE'], admin);
    fees.length = 0;
    const quoteId = (await quoteFor(german, traveller)).result!.id as string;
    const quote = await readQuote(quoteId, traveller);

    expect(quote.lines.at(-1)).toEqual({ label: 'cardFee', for: 'external', amount: 167 });
    expect(quote.total).toBe(10167);
    expect(quote.total).toBe(quote.lines.reduce((sum, line) => sum + line.amount, 0));
    // The provider was asked for the schedule's fees, each time: on 10,000, on 10,165, on 10,167.
    expect(fees).toEqual([
      { amount: 10000, currency: 'EUR' },
      { amount: 10165, currency: 'EUR' },
      { amount: 10167, currency: 'EUR' },
    ]);

    // A listing in another country is as it was, and the provider is not asked for it.
    fees.length = 0;
    const other = await readQuote((await quoteFor(french, traveller)).result!.id as string, traveller);
    expect(other.lines.map(line => line.label)).not.toContain('cardFee');
    expect(other.total).toBe(10000);
    expect(fees).toEqual([]);

    // A quote keeps its line, or has none, whatever the list says afterwards.
    await setCountries([], admin);
    expect(await readQuote(quoteId, traveller)).toEqual(quote);
    expect((await readQuote((await quoteFor(german, traveller)).result!.id as string, traveller)).total).toBe(10000);
  });

  it('is in the listing’s currency: a yen listing is asked in yen', async () => {
    const host = await account('card-fee-host-2@example.com', ['host']);
    const traveller = await account('card-fee-traveller-2@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const japanese = await listingIn(host, 'JP', onMain, 'JPY');
    await setCountries(['JP'], admin);

    fees.length = 0;
    const quote = await readQuote((await quoteFor(japanese, traveller)).result!.id as string, traveller);

    // 10,000 yen: the fee on 10,000 is 140 + 40 = 180, on 10,180 it is 143 + 40 = 183, on 10,183 it is 183.
    expect(quote.lines.at(-1)).toEqual({ label: 'cardFee', for: 'external', amount: 183 });
    expect(quote.total).toBe(10183);
    expect(fees.every(each => each.currency === 'JPY')).toBe(true);
    await setCountries([], admin);
  });
});

describe('Booking → Payments: the booking made from a quote with the line is paid whole, the line is the fee, and it is not refunded', () => {
  it('pays the total, pays the host the rest, receipts the line, counts the fee as the traveller’s and refunds all but the line', async () => {
    const host = await account('card-fee-host-3@example.com', ['host']);
    const traveller = await account('card-fee-traveller-3@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const listingId = await listingIn(host, 'DE');
    await setCountries(['DE'], admin);

    const quoteId = (await quoteFor(listingId, traveller)).result!.id as string;
    const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
    const booking = (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller)).json()) as Quote;
    expect(booking.lines.at(-1)).toEqual({ label: 'cardFee', for: 'external', amount: 167 });
    expect(booking.total).toBe(10167);
    await setCountries([], admin);

    // The payment is the booking's total, line included, and the provider's fee for it is the line.
    expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');
    const payment = await providerPaymentFor(bookingId);
    expect(payment.amount).toBe(10167);
    expect(feeOf(payment.amount, 'EUR')).toBe(167);
    expect(
      (
        await webhook('payment.succeeded', {
          id: payment.id,
          reference: payment.reference,
          amount: 10167,
          currency: 'EUR',
          fee: 167,
        })
      ).status,
    ).toBe(200);

    // The receipt is for the whole payment and names the line.
    const receipts = (await (await request('GET', '/receipts/mine', undefined, traveller)).json()) as {
      bookingId: string;
      kind: string;
      amount: number;
      cardFee: number;
    }[];
    expect(receipts.find(each => each.bookingId === bookingId)).toMatchObject({
      kind: 'payment',
      amount: 10167,
      cardFee: 167,
    });

    // The cost of payments: this fee is the traveller's.
    const costs = (await (await request('GET', `/admin/payment-costs?month=${MONTH}`, undefined, admin)).json()) as {
      provider: { fees: number; boreByHost: number; boreByAkoste: number; boreByTraveller: number };
    };
    expect(costs.provider.boreByTraveller).toBeGreaterThanOrEqual(167);
    expect(costs.provider.boreByHost + costs.provider.boreByAkoste + costs.provider.boreByTraveller).toBe(
      costs.provider.fees,
    );

    // Cancelled by the traveller, the booking owes back all but the line; the provider keeps its fee.
    expect((await command('POST', `/bookings/${bookingId}/cancel`, undefined, traveller)).status).toBe('SUCCESS');
    const cancelled = (await (await request('GET', `/bookings/${bookingId}`, undefined, traveller)).json()) as {
      cancellation: { refundable: number };
    };
    expect(cancelled.cancellation.refundable).toBe(10000);
    const refunds = (await (await request('GET', `/bookings/${bookingId}/refunds`, undefined, traveller)).json()) as {
      amount: number;
    }[];
    expect(refunds.reduce((sum, refund) => sum + refund.amount, 0)).toBe(10000);
  });
});

describe('Pricing → Booking: a listing in a listed country cannot be quoted without the provider', () => {
  it('refuses the quote with the provider’s own refusal, and leaves the other listings alone', async () => {
    const host = await account('card-fee-host-4@example.com', ['host'], onBare);
    const traveller = await account('card-fee-traveller-4@example.com', ['traveller'], onBare);
    const admin = await account(ADMIN, ['traveller'], onBare);
    const german = await listingIn(host, 'DE', onBare);
    const french = await listingIn(host, 'FR', onBare);

    // The list is empty: quotes are given as before, provider or not.
    expect((await quoteFor(german, traveller, onBare)).status).toBe('SUCCESS');

    expect((await setCountries(['DE'], admin, onBare)).status).toBe(200);
    const refused = await quoteFor(german, traveller, onBare);
    expect(refused.status).toBe('ERROR');
    expect(refused.error).toBe('PaymentProviderNotConfigured');
    expect((await quoteFor(french, traveller, onBare)).status).toBe('SUCCESS');
  });
});
