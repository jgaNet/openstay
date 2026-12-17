import { createHmac } from 'node:crypto';
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * A host is paid per booking, or weekly on a weekday of their choice (ADR 49). A weekly host's stays are paid in one payout on that
 * weekday (UTC), which lists its bookings; on other days nothing is paid to them, and a change of schedule pays nothing twice. The
 * application runs against a fake of the provider, which pays only the enabled accounts, as in the payouts suite.
 */
const PROVIDER_KEY = 'sk_test_payout_schedule';
const WEBHOOK_SECRET = 'whsec_test_payout_schedule';

let provider: Server;
let providerUrl: string;
let counter: number;
let enabledAccounts: Set<string>;
let last: { account: string; payment: string; payout: string };
let payoutCalls: { account: string; amount: number; reference: string; idempotencyKey: string }[];

beforeAll(async () => {
  counter = 0;
  enabledAccounts = new Set();
  payoutCalls = [];
  last = { account: '', payment: '', payout: '' };
  provider = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const send = (status: number, body: unknown) =>
        response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (request.headers.authorization !== `Bearer ${PROVIDER_KEY}`) return send(401, { error: 'key' });

      const body = JSON.parse(raw) as { amount: number; reference: string; account?: string };
      counter += 1;
      if (request.url === '/accounts') {
        last.account = `acct_${counter}`;
        return send(201, {
          id: last.account,
          status: 'pending',
          onboardingUrl: `https://provider.test/onboard/acct_${counter}`,
        });
      }
      if (request.url === '/payouts') {
        payoutCalls.push({
          account: body.account as string,
          amount: body.amount,
          reference: body.reference,
          idempotencyKey: String(request.headers['idempotency-key']),
        });
        if (!enabledAccounts.has(body.account as string)) return send(400, { error: 'account not enabled' });
        last.payout = `po_${counter}`;
        return send(201, {
          id: last.payout,
          account: body.account,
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

type Payout = { id: string; bookingIds: string[]; amount: number; currency: string; status: string; at: string };
const readPayouts = async (token: string): Promise<Payout[]> =>
  ((await (await request('GET', '/hosts/me/payouts', undefined, token)).json()) as { items: Payout[] }).items;

const readSchedule = async (token: string) => {
  const response = await request('GET', '/hosts/me/payout-schedule', undefined, token);
  return { status: response.status, body: (await response.json()) as { schedule: string; weekday: string | null } };
};

async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let attempt = 0; attempt < 400 && !done(value); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 20));
    value = await read();
  }
  if (!done(value)) throw new Error('The condition never held');
  return value;
}

/** The traveller confirms the arrival once Booking has heard the stay is paid: the host's payout is released (ADR 118). */
async function confirmArrival(bookingId: string, traveller: string): Promise<void> {
  const confirmed = await waitFor(
    () => command('POST', `/bookings/${bookingId}/confirm-arrival`, undefined, traveller),
    settled => settled.status === 'SUCCESS',
  );
  expect(confirmed.status).toBe('SUCCESS');
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const readBooking = async (bookingId: string, token: string) =>
  (await (await request('GET', `/bookings/${bookingId}`, undefined, token)).json()) as { total: number };

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
/** The weekday of a day, in UTC, as the host names it: the same days the sweep pays on. */
const weekdayOf = (day: string): string => WEEKDAYS[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7] as string;

const TODAY = new Date().toISOString().slice(0, 10);
const TOMORROW = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
const TODAYS_WEEKDAY = weekdayOf(TODAY);
const OTHER_WEEKDAY = weekdayOf(TOMORROW);

/** A host with an account the provider has not enabled yet: the host, and the account's provider id. */
async function hostWithAccount(tag: string): Promise<{ host: string; providerAccount: string }> {
  const host = await account(`host-${tag}-schedule-e2e@example.com`, ['host']);
  expect((await command('POST', '/hosts/me/payout-account', undefined, host)).status).toBe('SUCCESS');
  return { host, providerAccount: last.account };
}

/**
 * A stay that began today (UTC) at a listing of the host, paid in full, with the fee the provider took: what the host is owed is `net`.
 * The listing is in the euro, or in the currency given (ADR 88).
 */
async function paidStay(tag: string, host: string, currency = 'EUR'): Promise<{ bookingId: string; net: number }> {
  const traveller = await account(`traveller-${tag}-schedule-e2e@example.com`, ['traveller']);
  const listingId = (
    await command(
      'POST',
      '/listings',
      {
        title: `A flat for ${tag}`,
        city: 'Porto',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 2000,
        cancellationPolicy: 'flexible',
        currency,
      },
      host,
    )
  ).result!.id as string;
  await command('POST', `/listings/${listingId}/publish`, undefined, host);
  const quoteId = (
    await command('POST', '/quotes', { listingId, checkIn: TODAY, checkOut: TOMORROW, guests: 2 }, traveller)
  ).result!.id as string;
  const bookingId = (await command('POST', '/bookings', { quoteId }, traveller)).result!.id as string;
  const { total } = await readBooking(bookingId, traveller);
  expect((await command('POST', `/bookings/${bookingId}/pay`, undefined, traveller)).status).toBe('SUCCESS');

  const fee = 1000;
  expect(
    await webhook({
      id: `evt_payment_succeeded_${tag}`,
      type: 'payment.succeeded',
      created: 1,
      data: { id: last.payment, amount: total, fee, reference: bookingId },
    }),
  ).toBe(200);
  await confirmArrival(bookingId, traveller);
  return { bookingId, net: total - fee };
}

async function enable(providerAccount: string, tag: string): Promise<void> {
  enabledAccounts.add(providerAccount);
  expect(
    await webhook({
      id: `evt_account_enabled_${tag}`,
      type: 'account.updated',
      created: 2,
      data: { id: providerAccount, status: 'enabled' },
    }),
  ).toBe(200);
}

describe('A host chooses how they are paid (ADR 49)', () => {
  it('is paid daily, with no weekday, until the host chooses otherwise, and a host with no account gets that default', async () => {
    const host = await account('host-default-schedule-e2e@example.com', ['host']);
    expect(await readSchedule(host)).toEqual({ status: 200, body: { schedule: 'daily', weekday: null } });

    const traveller = await account('traveller-default-schedule-e2e@example.com', ['traveller']);
    expect(await readSchedule(traveller)).toMatchObject({ status: 403 });
  });

  it('pays a weekly host one payout per currency on its weekday, and a live payout in one currency holds nothing back in another (ADR 88)', async () => {
    const { host, providerAccount } = await hostWithAccount('currencies');
    expect(
      (await command('PUT', '/hosts/me/payout-schedule', { schedule: 'weekly', weekday: TODAYS_WEEKDAY }, host)).status,
    ).toBe('SUCCESS');

    // The euro stay is paid out first; the sterling stay is paid later the same day, and is still paid that day.
    const euro = await paidStay('currencies-eur', host);
    await enable(providerAccount, 'currencies');
    await waitFor(
      () => readPayouts(host),
      payouts => payouts.length === 1,
    );

    const pounds = await paidStay('currencies-gbp', host, 'GBP');
    const listed = await waitFor(
      () => readPayouts(host),
      payouts => payouts.length === 2,
    );
    expect(listed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ bookingIds: [euro.bookingId], amount: euro.net, currency: 'EUR', status: 'pending' }),
        expect.objectContaining({
          bookingIds: [pounds.bookingId],
          amount: pounds.net,
          currency: 'GBP',
          status: 'pending',
        }),
      ]),
    );
    expect(payoutCalls.filter(call => call.account === providerAccount)).toHaveLength(2);
  });

  it('refuses a weekly schedule with no weekday, a day that is not one, and a schedule that is neither daily nor weekly', async () => {
    const { host } = await hostWithAccount('refused');

    expect((await command('PUT', '/hosts/me/payout-schedule', { schedule: 'weekly' }, host)).status).toBe('ERROR');
    expect(
      (await command('PUT', '/hosts/me/payout-schedule', { schedule: 'weekly', weekday: 'funday' }, host)).status,
    ).toBe('ERROR');
    expect((await command('PUT', '/hosts/me/payout-schedule', { schedule: 'hourly' }, host)).status).toBe('ERROR');
    expect(await readSchedule(host)).toEqual({ status: 200, body: { schedule: 'daily', weekday: null } });
  });

  it('refuses a body with no schedule at all, before anything is asked', async () => {
    const { host } = await hostWithAccount('shape');
    expect((await request('PUT', '/hosts/me/payout-schedule', { weekday: 'monday' }, host)).status).toBe(400);
  });

  it('pays a weekly host on its weekday in one payout that lists the bookings, and nothing on other days', async () => {
    const weekly = await hostWithAccount('weekly');
    const otherDay = await hostWithAccount('otherday');

    expect(
      (await command('PUT', '/hosts/me/payout-schedule', { schedule: 'weekly', weekday: TODAYS_WEEKDAY }, weekly.host))
        .result,
    ).toEqual({ schedule: 'weekly', weekday: TODAYS_WEEKDAY });
    expect(await readSchedule(weekly.host)).toEqual({
      status: 200,
      body: { schedule: 'weekly', weekday: TODAYS_WEEKDAY },
    });
    expect(
      (await command('PUT', '/hosts/me/payout-schedule', { schedule: 'weekly', weekday: OTHER_WEEKDAY }, otherDay.host))
        .status,
    ).toBe('SUCCESS');

    const first = await paidStay('weekly-first', weekly.host);
    const second = await paidStay('weekly-second', weekly.host);
    await paidStay('otherday', otherDay.host);

    await enable(weekly.providerAccount, 'weekly');
    await enable(otherDay.providerAccount, 'otherday');

    const listed = await waitFor(
      () => readPayouts(weekly.host),
      payouts => payouts.length === 1,
    );
    expect(listed).toEqual([
      expect.objectContaining({
        bookingIds: expect.arrayContaining([first.bookingId, second.bookingId]),
        amount: first.net + second.net,
        status: 'pending',
      }),
    ]);
    expect(listed[0]?.bookingIds).toHaveLength(2);

    // One request to the provider, for the sum, under an id of Akoste's own that is no booking's.
    const weeklyCalls = payoutCalls.filter(call => call.account === weekly.providerAccount);
    expect(weeklyCalls).toHaveLength(1);
    expect(weeklyCalls[0]).toMatchObject({ amount: first.net + second.net });
    expect(weeklyCalls[0]?.reference).not.toBe(first.bookingId);
    expect(weeklyCalls[0]?.reference).not.toBe(second.bookingId);
    expect(weeklyCalls[0]?.idempotencyKey).toBe(`payout:${weeklyCalls[0]?.reference}:1`);

    // The other host's stay waits for its weekday: nothing is asked for it today, however many sweeps run.
    await sleep(1500);
    expect(payoutCalls.filter(call => call.account === otherDay.providerAccount)).toHaveLength(0);
    expect(await readPayouts(otherDay.host)).toEqual([]);
  });

  it('pays nothing twice when the schedule changes, and what is owed waits for the schedule that allows it', async () => {
    const { host, providerAccount } = await hostWithAccount('changes');
    await command('PUT', '/hosts/me/payout-schedule', { schedule: 'weekly', weekday: TODAYS_WEEKDAY }, host);
    const stay = await paidStay('changes', host);
    await enable(providerAccount, 'changes');

    const paid = await waitFor(
      () => readPayouts(host),
      payouts => payouts.length === 1,
    );
    expect(paid[0]).toMatchObject({ bookingIds: [stay.bookingId], amount: stay.net, status: 'pending' });

    // Back to daily, and then to a weekly day that is not today: the booking that is paid is not asked again.
    expect((await command('PUT', '/hosts/me/payout-schedule', { schedule: 'daily' }, host)).status).toBe('SUCCESS');
    expect(await readSchedule(host)).toEqual({ status: 200, body: { schedule: 'daily', weekday: null } });
    expect(
      (await command('PUT', '/hosts/me/payout-schedule', { schedule: 'weekly', weekday: OTHER_WEEKDAY }, host)).status,
    ).toBe('SUCCESS');
    await sleep(1500);

    expect(payoutCalls.filter(call => call.account === providerAccount)).toHaveLength(1);
    expect(await readPayouts(host)).toHaveLength(1);
  });

  it('names the weekdays from monday to sunday only', () => {
    expect(WEEKDAYS).toEqual(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']);
  });
});
