import { createHmac, randomUUID } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * The transparency figures over HTTP (feature 82, ADR 83): an administrator enters a month's running costs and anyone reads a month's
 * figures. The provider's fees and the donations paid are the ones a paid donation brings, so the test pays a donation through the webhook.
 * Each entry of running costs is one audit entry, read by its month.
 */
const ADMIN = 'transparency-admin-1@example.com';
const VISITOR = 'transparency-visitor-1@example.com';
const DONOR = 'transparency-donor-1@example.com';
const SECRET = 'whsec_transparency_test';
const YEAR_SECONDS = 365 * 24 * 60 * 60;

let provider: Server;
let providerUrl: string;
/** The provider's payment id it issued per reference, as the provider's webhooks name the payment. */
const issued: Record<string, string> = {};
let asked = 0;

let app: FastifyApplication;
let api: string;
let donor: string;

beforeAll(async () => {
  provider = createServer((req, res) => {
    let body = '';
    req.on('data', chunk => (body += chunk));
    req.on('end', () => {
      const { amount, reference } = JSON.parse(body) as { amount: number; reference: string };
      asked += 1;
      const id = `pay_transparency_${asked}`;
      issued[reference] = id;
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({ id, amount, reference, status: 'requires_payment', payUrl: `https://pay.example/${id}` }),
      );
    });
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
  providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;

  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: ADMIN,
    clockOffsetDays: 0,
    paymentTtlSeconds: YEAR_SECONDS,
    paymentProviderUrl: providerUrl,
    paymentProviderKey: 'provider-key',
    paymentWebhookSecret: SECRET,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  donor = await account(DONOR);
});

afterAll(async () => {
  await app.stop();
  provider.close();
});

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

async function account(email: string): Promise<string> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles: ['traveller'],
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

async function settled(operationId: string): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (await request('GET', `/operations/${operationId}`)).json()) as { status: string };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

/** A webhook of the provider, signed as the provider signs it (request 26). */
function webhook(type: string, data: Record<string, unknown>) {
  const raw = JSON.stringify({ id: `evt_${randomUUID()}`, type, created: Math.floor(Date.now() / 1000), data });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', SECRET).update(`${t}.${raw}`).digest('hex');
  return fetch(`${api}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${v1}` },
    body: raw,
  });
}

/** Polls until the provider has been asked for the reference, so its payment id is known. */
async function asking(reference: string): Promise<string> {
  for (let attempt = 0; attempt < 200 && !issued[reference]; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  return issued[reference];
}

/** Gives a donation, and has the provider say it is paid with `fee`, so the donation is paid at the clock's moment; answers its id. */
async function paidDonation(amount: number, fee: number): Promise<string> {
  const given = await request('POST', '/donations', { amount, public: false, name: null }, donor);
  const { id } = (await given.json()) as { id: string };
  const reference = `donation:${id}`;
  const payment = await asking(reference);
  const res = await webhook('payment.succeeded', { id: payment, reference, amount, fee });
  expect(res.status).toBe(200);
  for (let attempt = 0; attempt < 200; attempt++) {
    const read = (await (await request('GET', `/donations/${id}`, undefined, donor)).json()) as { status: string };
    if (read.status === 'paid') return id;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The donation was never paid');
}

const figuresOf = async (month: string) =>
  (await (await request('GET', `/transparency?month=${month}`)).json()) as Figures;

async function idOf(token: string): Promise<string> {
  return ((await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string }).id;
}

/** The audit entries of a month, polled until one of `action` is written, as the policy's entries are written asynchronously. */
async function auditOf(month: string, token: string): Promise<Array<Record<string, unknown>>> {
  let entries: Array<Record<string, unknown>> = [];
  for (let attempt = 0; attempt < 400; attempt++) {
    entries = (await (await request('GET', `/admin/audit?subjectId=${month}`, undefined, token)).json()) as Array<
      Record<string, unknown>
    >;
    if (entries.length > 0) break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  return entries;
}

/** The month the clock is in now, in UTC, as Akoste reads it (no offset in this test). */
const thisMonth = new Date().toISOString().slice(0, 7);

type Figures = {
  month: string;
  bookings: number;
  providerFees: number;
  donations: number;
  runningCosts: number;
  costPerBooking: number | null;
};

describe('PUT /admin/running-costs/{month}', () => {
  it('refuses anyone who is not an administrator with 403, and a request signed in by nobody with 401', async () => {
    const visitor = await account(VISITOR);

    expect((await request('PUT', '/admin/running-costs/2026-10', { amount: 100 }, visitor)).status).toBe(403);
    expect((await request('PUT', '/admin/running-costs/2026-10', { amount: 100 })).status).toBe(401);
  });

  it('refuses a body with no amount with 400', async () => {
    const admin = await account(ADMIN);

    expect((await request('PUT', '/admin/running-costs/2026-10', {}, admin)).status).toBe(400);
  });

  it('refuses a month that is not one with 422, and an amount that is not a whole number of cents, 0 or more, with 422 too', async () => {
    const admin = await account(ADMIN);

    for (const [month, amount, rule] of [
      ['2026-13', 100, 'InvalidMonth'],
      ['2026-10-01', 100, 'InvalidMonth'],
      ['2026-10', -1, 'InvalidRunningCosts'],
      ['2026-10', 1.5, 'InvalidRunningCosts'],
    ] as const) {
      const res = await request('PUT', `/admin/running-costs/${month}`, { amount }, admin);
      expect(res.status).toBe(422);
      expect(((await res.json()) as { error: string }).error).toBe(rule);
    }
  });

  it("enters a month's running costs for an administrator, and entering them again replaces them", async () => {
    const admin = await account(ADMIN);

    const first = await request('PUT', '/admin/running-costs/2026-10', { amount: 50000 }, admin);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ month: '2026-10', amount: 50000 });

    const again = await request('PUT', '/admin/running-costs/2026-10', { amount: 12000 }, admin);
    expect(again.status).toBe(200);

    const read = (await (await request('GET', '/transparency?month=2026-10')).json()) as Figures;
    expect(read.runningCosts).toBe(12000);
  });
});

describe('GET /transparency', () => {
  it('refuses a page with no month, or with a month that is not YYYY-MM, with 400: there is no default month', async () => {
    expect((await request('GET', '/transparency')).status).toBe(400);
    expect((await request('GET', '/transparency?month=2026-7')).status).toBe(400);
    expect((await request('GET', '/transparency?month=2026-13')).status).toBe(400);
  });

  it('reads a month with nothing in it as zeros and no cost per booking, to anyone signed in or not', async () => {
    const res = await request('GET', '/transparency?month=1999-01');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      month: '1999-01',
      bookings: 0,
      providerFees: 0,
      otherProviderFees: [],
      donations: 0,
      runningCosts: 0,
      costPerBooking: null,
    });
  });

  it('counts the donations a month paid and the provider fees of its payments, and a failed payment counts nothing', async () => {
    await paidDonation(5000, 300);
    await paidDonation(1000, 40);
    const given = await request('POST', '/donations', { amount: 2000, public: false, name: null }, donor);
    const { id } = (await given.json()) as { id: string };
    const reference = `donation:${id}`;
    await asking(reference);
    await webhook('payment.failed', { id: issued[reference], reference, reason: 'declined' });

    const read = (await (await request('GET', `/transparency?month=${thisMonth}`)).json()) as Figures;
    expect(read).toEqual({
      month: thisMonth,
      bookings: 0,
      providerFees: 340,
      otherProviderFees: [],
      donations: 6000,
      runningCosts: 0,
      costPerBooking: null,
    });
  });
});

describe('The audit log of running costs (feature 82)', () => {
  it('keeps each entry of a month as an audit entry, oldest first, with no note', async () => {
    const admin = await account(ADMIN);

    const entries = await untilEntries(admin, 2);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ action: 'running-costs-set', subjectId: '2026-10', note: null });
    expect(entries[1]).toMatchObject({ action: 'running-costs-set', subjectId: '2026-10', note: null });
  });
});

/** The audit entries of a month, polled until there are `count` of them, as the policy's entries are written asynchronously. */
async function untilEntries(token: string, count: number): Promise<Array<Record<string, unknown>>> {
  let entries: Array<Record<string, unknown>> = [];
  for (let attempt = 0; attempt < 200; attempt++) {
    entries = (await (await request('GET', '/admin/audit?subjectId=2026-10', undefined, token)).json()) as Array<
      Record<string, unknown>
    >;
    if (entries.length >= count) break;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  return entries;
}

describe('Accounts → Sustainability', () => {
  it('lets the administrator Accounts answered the sign-up with enter running costs, refuses a visitor, and names that account in the entry', async () => {
    const admin = await account(ADMIN);
    const adminId = await idOf(admin);
    const visitor = await account('transparency-visitor-accounts@example.com');

    expect((await request('PUT', '/admin/running-costs/2026-09', { amount: 300 }, visitor)).status).toBe(403);
    expect((await request('PUT', '/admin/running-costs/2026-09', { amount: 300 }, admin)).status).toBe(200);

    const entries = await auditOf('2026-09', admin);
    expect(entries.find(each => each.action === 'running-costs-set')).toMatchObject({ adminId, subjectId: '2026-09' });
    expect((await figuresOf('2026-09')).runningCosts).toBe(300);
  });
});

describe('Payments → Sustainability', () => {
  it('counts the provider fee of a paid donation in the month it was paid, the fee the donor reads being the one counted', async () => {
    const thisMonth = new Date().toISOString().slice(0, 7);
    const feesBefore = (await figuresOf(thisMonth)).providerFees;

    const id = await paidDonation(4000, 125);

    const read = (await (await request('GET', `/donations/${id}`, undefined, donor)).json()) as { fee: number };
    expect(read.fee).toBe(125);
    expect((await figuresOf(thisMonth)).providerFees - feesBefore).toBe(read.fee);
  });
});
