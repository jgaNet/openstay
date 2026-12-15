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
 * Monthly donations (ADR 139), over HTTP, against a fake of the provider and of the notice service: an account pledges an amount every
 * month, and Payments opens the provider's subscription under the pledge; each month the provider takes is one donation, paid, that names
 * the pledge; the donor stops it or changes its amount, and the provider is told; a subscription the provider gives up lapses the pledge,
 * and the donor is offered a notice. Every refusal the pledge can return is named here.
 */
const SECRET = 'whsec_monthly_donations_test';
const ADMIN = 'monthly-admin@example.com';

type Call = { path: string; body: Record<string, unknown>; idempotencyKey: string | undefined };
const calls: Call[] = [];
const offers: { kind: string; accountId?: string }[] = [];

let provider: Server;
let notices: Server;
let app: FastifyApplication;
let bare: FastifyApplication;
let api: string;
let bareApi: string;

beforeAll(async () => {
  provider = createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => (raw += chunk));
    req.on('end', () => {
      const body = (raw === '' ? {} : JSON.parse(raw)) as Record<string, unknown>;
      const path = req.url ?? '';
      if (path.startsWith('/transactions')) {
        res.writeHead(200, { 'content-type': 'application/json' }).end('[]');
        return;
      }
      calls.push({ path, body, idempotencyKey: req.headers['idempotency-key'] as string | undefined });
      if (path === '/subscriptions') {
        const id = `cs_${calls.length}`;
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ id, status: 'open', payUrl: `https://pay.example/${id}` }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    });
  });
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));

  notices = createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => (raw += chunk));
    req.on('end', () => {
      offers.push(JSON.parse(raw) as { kind: string; accountId?: string });
      res.writeHead(202).end();
    });
  });
  await new Promise<void>(resolve => notices.listen(0, '127.0.0.1', resolve));

  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    clockOffsetDays: 0,
    paymentProviderUrl: `http://127.0.0.1:${(provider.address() as AddressInfo).port}`,
    paymentProviderKey: 'provider-key',
    paymentWebhookSecret: SECRET,
    adminEmails: ADMIN,
    notifyUrl: `http://127.0.0.1:${(notices.address() as AddressInfo).port}/notify`,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;

  bare = await createApplication({ clockOffsetDays: 0 });
  await bare.start(0);
  bareApi = `${bare.address}/${bare.apiPrefix}`;
});

afterAll(async () => {
  await app.stop();
  await bare.stop();
  await new Promise(resolve => provider.close(resolve));
  await new Promise(resolve => notices.close(resolve));
});

const request = (base: string, method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

/** A command answered as request 1 says: 200 with its result, or a refusal named by its rule. */
async function act(base: string, method: string, path: string, body: unknown, token: string) {
  const response = await request(base, method, path, body, token);
  const payload = (await response.json()) as Record<string, unknown>;
  if (response.status === 200) return { ok: true as const, result: payload as { id: string } };
  return { ok: false as const, status: response.status, error: payload.error as string };
}

async function pledged(token: string, body: unknown = { amount: 1000 }): Promise<string> {
  const made = await act(api, 'POST', '/monthly-donations', body, token);
  if (!made.ok) throw new Error(made.error);
  return made.result.id;
}

type Person = { token: string; id: string };

async function account(base: string, email: string): Promise<Person> {
  const accepted = await request(base, 'POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles: ['traveller'],
  });
  const { operationId } = (await accepted.json()) as { operationId: string };
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (await request(base, 'GET', `/operations/${operationId}`)).json()) as { status: string };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') break;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  await administrators.listed(email);
  const login = await request(base, 'POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request(base, 'GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

type Monthly = {
  id: string;
  amount: number;
  public: boolean;
  name: string | null;
  status: string;
  payUrl: string | null;
  monthsPaid: number;
  createdAt: string;
  endedAt: string | null;
};

type DonationBody = { id: string; amount: number; status: string; fee: number; monthlyDonationId: string | null };

async function read(id: string, token: string): Promise<Monthly> {
  return (await (await request(api, 'GET', `/monthly-donations/${id}`, undefined, token)).json()) as Monthly;
}

/** Polls until `done` holds: the reactions that move a pledge run after the command or the webhook answered. */
async function until<T>(get: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await get();
  for (let attempt = 0; attempt < 400 && !done(value); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 5));
    value = await get();
  }
  return value;
}

/** A webhook of the provider, signed as the provider signs it (request 26). */
async function webhook(type: string, data: Record<string, unknown>): Promise<number> {
  const raw = JSON.stringify({ id: `evt_${randomUUID()}`, type, created: Math.floor(Date.now() / 1000), data });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', SECRET).update(`${t}.${raw}`).digest('hex');
  const response = await fetch(`${api}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${v1}` },
    body: raw,
  });
  return response.status;
}

const charged = (monthlyId: string, invoice: string, amount = 1000) =>
  webhook('subscription.charged', {
    id: invoice,
    subscription: `sub_${monthlyId}`,
    reference: `monthly-donation:${monthlyId}`,
    amount,
    fee: 40,
  });

async function active(token: string): Promise<string> {
  const id = await pledged(token);
  await until(
    async () =>
      calls.filter(call => call.path === '/subscriptions' && call.body.reference === `monthly-donation:${id}`),
    found => found.length > 0,
  );
  expect(await charged(id, `in_${id}_1`)).toBe(200);
  await until(
    () => read(id, token),
    monthly => monthly.status === 'active',
  );
  return id;
}

describe('Monthly donations (ADR 139)', () => {
  it('is refused without a payment provider', async () => {
    const donor = await account(bareApi, 'monthly-bare@example.com');
    expect(await act(bareApi, 'POST', '/monthly-donations', { amount: 1000 }, donor.token)).toMatchObject({
      ok: false,
      error: 'NoPaymentProvider',
    });
  });

  it('refuses an amount under 100 cents and a public pledge without a name, and a caller who is not signed in', async () => {
    const donor = await account(api, 'monthly-refused@example.com');
    expect(await act(api, 'POST', '/monthly-donations', { amount: 99 }, donor.token)).toMatchObject({
      ok: false,
      error: 'InvalidDonationAmount',
    });
    expect(await act(api, 'POST', '/monthly-donations', { amount: 500, public: true }, donor.token)).toMatchObject({
      ok: false,
      error: 'InvalidDonationName',
    });
    expect((await request(api, 'POST', '/monthly-donations', { amount: 500 })).status).toBe(401);
  });

  it('opens the provider’s subscription once under the pledge, and shows its page to the donor alone', async () => {
    const donor = await account(api, 'monthly-pledge@example.com');
    const other = await account(api, 'monthly-other@example.com');
    const id = await pledged(donor.token, { amount: 1500, public: true, name: 'Ada' });

    const monthly = await until(
      () => read(id, donor.token),
      found => found.payUrl !== null,
    );
    expect(monthly).toMatchObject({ id, amount: 1500, public: true, name: 'Ada', status: 'pending', monthsPaid: 0 });
    expect(monthly.payUrl).toMatch(/^https:\/\/pay\.example\/cs_/);
    const opened = calls.filter(
      call => call.path === '/subscriptions' && call.body.reference === `monthly-donation:${id}`,
    );
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatchObject({
      body: { amount: 1500, currency: 'EUR' },
      idempotencyKey: `donation-subscription:${id}`,
    });

    expect((await request(api, 'GET', `/monthly-donations/${id}`, undefined, other.token)).status).toBe(404);
    expect((await request(api, 'GET', `/monthly-donations/${id}`)).status).toBe(401);
    const mine = (await (
      await request(api, 'GET', '/monthly-donations/mine', undefined, donor.token)
    ).json()) as Monthly[];
    expect(mine.map(found => found.id)).toEqual([id]);
  });

  it('makes each month the provider takes one paid donation that names the pledge, counted once', async () => {
    const donor = await account(api, 'monthly-charged@example.com');
    const id = await active(donor.token);

    expect(await charged(id, `in_${id}_1`)).toBe(200);
    expect(await charged(id, `in_${id}_2`)).toBe(200);
    const monthly = await until(
      () => read(id, donor.token),
      found => found.monthsPaid === 2,
    );
    expect(monthly.status).toBe('active');

    const donations = await until(
      async () =>
        (await (await request(api, 'GET', '/donations/mine', undefined, donor.token)).json()) as DonationBody[],
      found => found.length === 2,
    );
    expect(donations).toHaveLength(2);
    for (const donation of donations) {
      expect(donation).toMatchObject({ amount: 1000, status: 'paid', fee: 40, monthlyDonationId: id });
    }
  });

  it('writes each month paid in the donations’ ledger, so the day’s reconciliation counts it under the pledge', async () => {
    const donor = await account(api, 'monthly-ledger@example.com');
    const admin = await account(api, ADMIN);
    const id = await active(donor.token);

    const day = new Date().toISOString().slice(0, 10);
    const response = await request(api, 'GET', `/admin/reconciliation?date=${day}`, undefined, admin.token);
    expect(response.status).toBe(200);
    const { mismatches } = (await response.json()) as { mismatches: { type: string; reference: string }[] };
    expect(mismatches.filter(mismatch => mismatch.reference === `monthly-donation:${id}`)).toEqual([
      { type: 'charge', reference: `monthly-donation:${id}`, currency: 'EUR', provider: null, akoste: 1000 },
      { type: 'fee', reference: `monthly-donation:${id}`, currency: 'EUR', provider: null, akoste: -40 },
    ]);
  });

  it('changes the amount at the provider from the next month, only once the pledge runs and only by its donor', async () => {
    const donor = await account(api, 'monthly-change@example.com');
    const other = await account(api, 'monthly-change-other@example.com');

    const pending = await pledged(donor.token);
    expect(
      await act(api, 'POST', `/monthly-donations/${pending}/change-amount`, { amount: 2000 }, donor.token),
    ).toMatchObject({
      ok: false,
      error: 'MonthlyDonationNotActive',
    });

    const id = await active(donor.token);
    expect(
      await act(api, 'POST', `/monthly-donations/${id}/change-amount`, { amount: 2000 }, other.token),
    ).toMatchObject({
      ok: false,
      error: 'MonthlyDonationNotYours',
    });
    expect(await act(api, 'POST', `/monthly-donations/${id}/change-amount`, { amount: 50 }, donor.token)).toMatchObject(
      {
        ok: false,
        error: 'InvalidDonationAmount',
      },
    );
    expect(
      await act(api, 'POST', `/monthly-donations/${id}/change-amount`, { amount: 2000 }, donor.token),
    ).toMatchObject({
      ok: true,
    });
    expect((await read(id, donor.token)).amount).toBe(2000);

    const changed = await until(
      async () => calls.filter(call => call.path === `/subscriptions/sub_${id}/amount`),
      found => found.length > 0,
    );
    expect(changed[0].body).toMatchObject({ amount: 2000, currency: 'EUR' });
    expect(
      (await request(api, 'POST', '/monthly-donations/no-such-pledge/change-amount', { amount: 2000 }, donor.token))
        .status,
    ).toBe(404);
  });

  it('is stopped by its donor, once, and the provider ends the subscription', async () => {
    const donor = await account(api, 'monthly-stop@example.com');
    const other = await account(api, 'monthly-stop-other@example.com');
    const id = await active(donor.token);

    expect(await act(api, 'POST', `/monthly-donations/${id}/stop`, {}, other.token)).toMatchObject({
      ok: false,
      error: 'MonthlyDonationNotYours',
    });
    expect(await act(api, 'POST', `/monthly-donations/${id}/stop`, {}, donor.token)).toMatchObject({ ok: true });
    const stopped = await read(id, donor.token);
    expect(stopped.status).toBe('stopped');
    expect(stopped.endedAt).not.toBeNull();

    await until(
      async () => calls.filter(call => call.path === `/subscriptions/sub_${id}/end`),
      found => found.length > 0,
    );
    expect(await act(api, 'POST', `/monthly-donations/${id}/stop`, {}, donor.token)).toMatchObject({
      ok: false,
      error: 'MonthlyDonationEnded',
    });
    expect(
      await act(api, 'POST', `/monthly-donations/${id}/change-amount`, { amount: 3000 }, donor.token),
    ).toMatchObject({
      ok: false,
      error: 'MonthlyDonationEnded',
    });

    // The provider then says the subscription ended: it was the donor's word, and nobody is told it was interrupted.
    expect(
      await webhook('subscription.ended', {
        subscription: `sub_${id}`,
        reference: `monthly-donation:${id}`,
        reason: 'cancellation_requested',
      }),
    ).toBe(200);
    await new Promise(resolve => setTimeout(resolve, 200));
    expect((await read(id, donor.token)).status).toBe('stopped');
    expect(
      offers.filter(offer => offer.kind === 'monthly-donation-interrupted' && offer.accountId === donor.id),
    ).toHaveLength(0);
  });

  it('is abandoned when the page of its first month expires unpaid, and nobody is told', async () => {
    const donor = await account(api, 'monthly-abandon@example.com');
    const id = await pledged(donor.token);
    await until(
      () => read(id, donor.token),
      found => found.payUrl !== null,
    );

    expect(
      await webhook('subscription.ended', {
        subscription: 'cs_unknown',
        reference: `monthly-donation:${id}`,
        reason: 'expired',
      }),
    ).toBe(200);
    const abandoned = await until(
      () => read(id, donor.token),
      found => found.status === 'abandoned',
    );
    expect(abandoned).toMatchObject({ status: 'abandoned', monthsPaid: 0 });
    expect(abandoned.endedAt).not.toBeNull();

    await new Promise(resolve => setTimeout(resolve, 200));
    expect(offers.filter(offer => offer.accountId === donor.id)).toHaveLength(0);
  });

  it('lapses when the provider gives up, and offers its donor a notice', async () => {
    const donor = await account(api, 'monthly-lapse@example.com');
    const id = await active(donor.token);

    expect(
      await webhook('subscription.ended', {
        subscription: `sub_${id}`,
        reference: `monthly-donation:${id}`,
        reason: 'payment_failed',
      }),
    ).toBe(200);
    const lapsed = await until(
      () => read(id, donor.token),
      found => found.status === 'lapsed',
    );
    expect(lapsed.endedAt).not.toBeNull();

    const offered = await until(
      async () => offers.filter(offer => offer.kind === 'monthly-donation-interrupted' && offer.accountId === donor.id),
      found => found.length > 0,
    );
    expect(offered).toHaveLength(1);
  });
});
