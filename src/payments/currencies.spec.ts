import { createHmac } from 'node:crypto';
import { createApplication, Application } from '../app';
import { DAY_MS, dateText } from '../dates';
import { Refusal } from '../errors';
import { testDatabase } from '../testing/database';
import { FakeProvider, ReceivedRequest, startFakeProvider } from './fake-provider';
import { PaymentProvider } from './provider';

const PASSWORD = 'correct horse';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const ADMIN = 'admin@example.com';
const PAYMENT_ENV = [
  'PAYMENT_PROVIDER_URL',
  'PAYMENT_PROVIDER_KEY',
  'PAYMENT_WEBHOOK_SECRET',
  'PAYMENT_TTL_SECONDS',
  'JOBS_INTERVAL_SECONDS',
] as const;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  token: string;
}

let databaseUrl: string;
const started: Application[] = [];
const providers: FakeProvider[] = [];
const savedEnvironment: Record<string, string | undefined> = {};

beforeEach(async () => {
  databaseUrl = await testDatabase();
  for (const name of PAYMENT_ENV) {
    savedEnvironment[name] = process.env[name];
    delete process.env[name];
  }
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  for (const provider of providers.splice(0)) {
    await provider.close();
  }
  for (const name of PAYMENT_ENV) {
    if (savedEnvironment[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnvironment[name];
  }
});

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Waits until `check` holds, looking again every 25 milliseconds; fails after five seconds. */
async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('the condition did not hold in time');
    await pause(25);
  }
}

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return dateText(today + days * DAY_MS);
}

/** This month, as `YYYY-MM` in UTC. */
const thisMonth = () => daysFromToday(0).slice(0, 7);

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

/** The weekday, in UTC, of today: the day a weekly host is paid on today. */
function weekdayToday(): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return WEEKDAYS[(new Date(today).getUTCDay() + 6) % 7];
}

/** Background work every second, so a payout is made within a second of being due. */
async function start(provider: FakeProvider): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    paymentProviderUrl: provider.url,
    paymentProviderKey: KEY,
    paymentWebhookSecret: SECRET,
    adminEmails: ADMIN,
    jobsIntervalSeconds: 1,
  });
  await app.start(0);
  started.push(app);
  return app;
}

async function providerAt(): Promise<FakeProvider> {
  const provider = await startFakeProvider(KEY);
  providers.push(provider);
  return provider;
}

async function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

/** A published listing of the host in `currency`, with a tourist tax of `touristTax` cents per guest a night. */
async function published(app: Application, owner: Account, currency: string, touristTax = 0): Promise<string> {
  const created = await send(app, 'POST', '/listings', { ...DESCRIPTION, currency }, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  if (touristTax > 0) {
    const declared = await send(
      app,
      'PUT',
      `/listings/${id}/tourist-tax`,
      { perGuestPerNight: touristTax },
      owner.token,
    );
    expect(declared.status).toBe(200);
  }
  return id;
}

/** Books a three-night stay of the listing that checks in `checkIn` days from today, answering the booking's id. */
async function bookingOf(app: Application, guest: Account, listingId: string, checkIn: number): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(checkIn), checkOut: daysFromToday(checkIn + 3), guests: 2 },
    guest.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** A stay of the listing, checking in today, paid through the provider: the provider's id of the payment, and the booking's id. */
async function paidStay(
  app: Application,
  provider: FakeProvider,
  guest: Account,
  listingId: string,
): Promise<{ id: string; paymentId: string }> {
  const id = await bookingOf(app, guest, listingId, 0);
  const response = await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token);
  expect(response.status).toBe(201);
  const paymentId = [...provider.payments.values()].at(-1)!.id;
  return { id, paymentId };
}

function eventBody(type: string, data: object): string {
  return JSON.stringify({
    id: `evt_${Math.random().toString(36).slice(2)}`,
    type,
    created: Math.floor(Date.now() / 1000),
    data,
  });
}

/** Delivers a webhook signed as the provider signs it. */
async function deliver(app: Application, type: string, data: object): Promise<number> {
  const body = eventBody(type, data);
  const t = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex');
  const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` },
    body,
  });
  return response.status;
}

/** The provider says the payment succeeded, with its fee. */
const succeed = (app: Application, paymentId: string, fee = 0) =>
  deliver(app, 'payment.succeeded', { id: paymentId, status: 'succeeded', fee });

/** The provider's account of the host is enabled, and the provider says so by its webhook. */
async function enable(app: Application, provider: FakeProvider, owner: Account): Promise<void> {
  const opened = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);
  expect(opened.status).toBe(201);
  const accountId = ((await opened.json()) as { id: string }).id;
  provider.setStatus(accountId, 'enabled');
  expect(await deliver(app, 'account.updated', { id: accountId, status: 'enabled' })).toBe(200);
}

const requestsTo = (provider: FakeProvider, method: string, path: string): ReceivedRequest[] =>
  provider.requests.filter(request => request.method === method && request.path === path);

describe('paying in a currency', () => {
  it('asks the provider for the payment in the listing’s currency, and the receipt is in it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await bookingOf(app, guest, await published(app, owner, 'GBP'), 20);

    expect((await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token)).status).toBe(201);
    const asked = requestsTo(provider, 'POST', '/payments');
    expect(asked).toHaveLength(1);
    expect(asked[0].body).toMatchObject({ reference: id, currency: 'GBP' });
    const paymentId = [...provider.payments.values()][0].id;
    expect(provider.payments.get(paymentId)!.currency).toBe('GBP');

    expect(await succeed(app, paymentId, 120)).toBe(200);
    const receipts = (await (await send(app, 'GET', '/receipts/mine', undefined, guest.token)).json()) as {
      kind: string;
      currency: string;
    }[];
    expect(receipts).toEqual([expect.objectContaining({ kind: 'payment', currency: 'GBP' })]);
  });

  it('asks the provider for a payment in euros for a listing in euros', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await bookingOf(app, guest, await published(app, owner, 'EUR'), 20);

    expect((await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token)).status).toBe(201);
    expect(requestsTo(provider, 'POST', '/payments')[0].body).toMatchObject({ currency: 'EUR' });
  });
});

describe('refunds and payouts in a currency', () => {
  it('a host refund of a stay in pounds is asked of the provider in pounds, and listed in pounds', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const stay = await paidStay(app, provider, guest, await published(app, owner, 'GBP'));
    expect(await succeed(app, stay.paymentId)).toBe(200);

    const refunded = await send(
      app,
      'POST',
      `/bookings/${stay.id}/refunds`,
      { amount: 1000, reason: 'a late cancellation' },
      owner.token,
    );
    expect(refunded.status).toBe(201);
    await until(() => requestsTo(provider, 'POST', '/refunds').length === 1);
    expect(requestsTo(provider, 'POST', '/refunds')[0].body).toMatchObject({ amount: 1000, currency: 'GBP' });

    const listed = (await (await send(app, 'GET', `/bookings/${stay.id}/refunds`, undefined, guest.token)).json()) as {
      amount: number;
      currency: string;
    }[];
    expect(listed).toEqual([expect.objectContaining({ amount: 1000, currency: 'GBP' })]);
  });

  it('pays the host in the booking’s currency: the payout is asked in pounds and listed in pounds', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    await enable(app, provider, owner);
    const stay = await paidStay(app, provider, guest, await published(app, owner, 'GBP'));
    expect(await succeed(app, stay.paymentId, 300)).toBe(200);

    await until(() => requestsTo(provider, 'POST', '/payouts').length === 1);
    expect(requestsTo(provider, 'POST', '/payouts')[0].body).toMatchObject({
      amount: expect.any(Number),
      currency: 'GBP',
      reference: stay.id,
    });
    const listed = (await (await send(app, 'GET', '/hosts/me/payouts', undefined, owner.token)).json()) as {
      currency: string;
    }[];
    expect(listed).toEqual([expect.objectContaining({ currency: 'GBP' })]);
  });
});

describe('money of several currencies is counted apart', () => {
  it('the statement lists euro movements only, the others being in their own currency', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const euros = await paidStay(app, provider, guest, await published(app, owner, 'EUR'));
    const pounds = await paidStay(app, provider, guest, await published(app, owner, 'GBP'));
    expect(await succeed(app, euros.paymentId)).toBe(200);
    expect(await succeed(app, pounds.paymentId)).toBe(200);

    const statement = (await (
      await send(
        app,
        'GET',
        `/hosts/me/statement?from=${daysFromToday(-1)}&to=${daysFromToday(2)}`,
        undefined,
        owner.token,
      )
    ).json()) as { lines: { bookingId: string; type: string }[]; balance: number };
    expect(statement.lines.map(line => [line.type, line.bookingId])).toEqual([['charge', euros.id]]);
  });

  it('a weekly payout is one currency: the host paid weekly in euros and in pounds is paid twice, one payout each', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    await enable(app, provider, owner);
    const scheduled = await send(
      app,
      'PUT',
      '/hosts/me/payout-schedule',
      { schedule: 'weekly', weekday: weekdayToday() },
      owner.token,
    );
    expect(scheduled.status).toBe(200);
    const euros = await paidStay(app, provider, guest, await published(app, owner, 'EUR'));
    const pounds = await paidStay(app, provider, guest, await published(app, owner, 'GBP'));
    expect(await succeed(app, euros.paymentId, 100)).toBe(200);
    expect(await succeed(app, pounds.paymentId, 50)).toBe(200);

    await until(() => requestsTo(provider, 'POST', '/payouts').length === 2);
    const asked = requestsTo(provider, 'POST', '/payouts').map(request => request.body as { currency: string });
    expect(asked.map(body => body.currency).sort()).toEqual(['EUR', 'GBP']);
    const listed = (await (await send(app, 'GET', '/hosts/me/payouts', undefined, owner.token)).json()) as {
      currency: string;
      bookingIds: string[];
    }[];
    expect(listed.map(payout => [payout.currency, payout.bookingIds])).toEqual(
      expect.arrayContaining([
        ['EUR', [euros.id]],
        ['GBP', [pounds.id]],
      ]),
    );
  });

  it('the tourist tax is one line per city and currency, its currencies in alphabetical order', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const euros = await paidStay(app, provider, guest, await published(app, owner, 'EUR', 350));
    const pounds = await paidStay(app, provider, guest, await published(app, owner, 'GBP', 200));
    expect(await succeed(app, euros.paymentId)).toBe(200);
    expect(await succeed(app, pounds.paymentId)).toBe(200);

    const response = await send(app, 'GET', `/hosts/me/tourist-tax?month=${thisMonth()}`, undefined, owner.token);
    expect(response.status).toBe(200);
    // Two guests for three nights, at the rate of each listing.
    expect(await response.json()).toEqual([
      { city: 'Lisbon', currency: 'EUR', collected: 2 * 3 * 350 },
      { city: 'Lisbon', currency: 'GBP', collected: 2 * 3 * 200 },
    ]);
  });

  it('reconciles a movement by its currency: the same reference in another currency is a mismatch', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const admin = await account(app, ADMIN, ['traveller']);
    const stay = await paidStay(app, provider, guest, await published(app, owner, 'GBP'));
    expect(await succeed(app, stay.paymentId)).toBe(200);
    const total = (await (await send(app, 'GET', `/bookings/${stay.id}`, undefined, guest.token)).json()) as {
      total: number;
    };
    provider.transactions.push({
      id: 'txn_1',
      type: 'charge',
      amount: total.total,
      currency: 'EUR',
      reference: stay.id,
      object: stay.paymentId,
      at: new Date().toISOString(),
    });

    const response = await send(app, 'GET', `/admin/reconciliation?date=${daysFromToday(0)}`, undefined, admin.token);
    expect(response.status).toBe(200);
    const reconciliation = (await response.json()) as {
      matched: number;
      mismatches: { type: string; reference: string; currency: string; provider: number | null }[];
    };
    expect(reconciliation.matched).toBe(0);
    expect(reconciliation.mismatches.map(mismatch => [mismatch.currency, mismatch.provider])).toEqual([
      ['EUR', total.total],
      ['GBP', null],
    ]);
  });

  it('counts the payments of the currency asked in the payment costs, euros when none is asked, and refuses another code', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const admin = await account(app, ADMIN, ['traveller']);
    const stay = await paidStay(app, provider, guest, await published(app, owner, 'GBP'));
    expect(await succeed(app, stay.paymentId, 100)).toBe(200);

    const pounds = (await (
      await send(app, 'GET', `/admin/payment-costs?month=${thisMonth()}&currency=GBP`, undefined, admin.token)
    ).json()) as { currency: string; provider: { payments: number; fees: number } };
    expect(pounds).toMatchObject({ currency: 'GBP', provider: { payments: 1, fees: 100 } });

    const euros = (await (
      await send(app, 'GET', `/admin/payment-costs?month=${thisMonth()}`, undefined, admin.token)
    ).json()) as { currency: string; provider: { payments: number } };
    expect(euros).toMatchObject({ currency: 'EUR', provider: { payments: 0 } });

    const refused = await send(
      app,
      'GET',
      `/admin/payment-costs?month=${thisMonth()}&currency=USD`,
      undefined,
      admin.token,
    );
    expect(refused.status).toBe(400);
  });

  it('the transparency page counts the fees in euros, and gives the fees in other currencies apart, in alphabetical order', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const pounds = await paidStay(app, provider, guest, await published(app, owner, 'GBP'));
    const euros = await paidStay(app, provider, guest, await published(app, owner, 'EUR'));
    const francs = await paidStay(app, provider, guest, await published(app, owner, 'CHF'));
    expect(await succeed(app, pounds.paymentId, 150)).toBe(200);
    expect(await succeed(app, euros.paymentId, 200)).toBe(200);
    expect(await succeed(app, francs.paymentId, 90)).toBe(200);

    const read = (await (await send(app, 'GET', `/transparency?month=${thisMonth()}`)).json()) as {
      providerFees: number;
      otherProviderFees: { currency: string; amount: number }[];
    };
    expect(read.providerFees).toBe(200);
    expect(read.otherProviderFees).toEqual([
      { currency: 'CHF', amount: 90 },
      { currency: 'GBP', amount: 150 },
    ]);
  });
});

describe('the provider’s currency', () => {
  it('is sent with every request, answered back, and a refund in another currency than its payment is refused', async () => {
    const provider = await providerAt();
    const client = new PaymentProvider(provider.url, KEY);

    const payment = await client.createPayment(1000, 'GBP', 'booking-1', 'key-1');
    expect(payment.currency).toBe('GBP');
    expect(provider.requests.at(-1)!.body).toEqual({ amount: 1000, currency: 'GBP', reference: 'booking-1' });

    const refund = await client.createRefund(payment.id, 500, 'GBP', 'booking-1', 'key-2');
    expect(refund.currency).toBe('GBP');

    await expect(client.createRefund(payment.id, 100, 'EUR', 'booking-1', 'key-3')).rejects.toBeInstanceOf(Refusal);
  });

  it('a payment asked without a currency is in euros at the provider', async () => {
    const provider = await providerAt();
    const client = new PaymentProvider(provider.url, KEY);
    const payment = await client.createPayment(1000, 'EUR', 'donation-1', 'key-4');
    expect(provider.payments.get(payment.id)!.currency).toBe('EUR');
  });
});

describe('a hold or a stop of payouts is kept to its currency', () => {
  it('a dispute open on a payment in pounds holds the pounds payout only: the euro payout is made', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    await enable(app, provider, owner);
    const euros = await paidStay(app, provider, guest, await published(app, owner, 'EUR'));
    const pounds = await paidStay(app, provider, guest, await published(app, owner, 'GBP'));
    expect(await succeed(app, euros.paymentId, 100)).toBe(200);
    expect(await succeed(app, pounds.paymentId, 100)).toBe(200);
    expect(await deliver(app, 'dispute.created', { id: 'dp_1', payment: pounds.paymentId, amount: 1000 })).toBe(200);

    await until(() => requestsTo(provider, 'POST', '/payouts').length === 1);
    await pause(1200);
    const asked = requestsTo(provider, 'POST', '/payouts');
    expect(asked).toHaveLength(1);
    expect(asked[0].body).toMatchObject({ currency: 'EUR', reference: euros.id });
  });

  it('while the account is disabled nothing is paid, in pounds or in euros; both are paid once it is enabled again', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    await enable(app, provider, owner);
    const [accountId] = [...provider.accounts.keys()];
    expect(await deliver(app, 'account.updated', { id: accountId, status: 'disabled' })).toBe(200);
    const euros = await paidStay(app, provider, guest, await published(app, owner, 'EUR'));
    const pounds = await paidStay(app, provider, guest, await published(app, owner, 'GBP'));
    expect(await succeed(app, euros.paymentId)).toBe(200);
    expect(await succeed(app, pounds.paymentId)).toBe(200);

    await pause(1200);
    expect(requestsTo(provider, 'POST', '/payouts')).toHaveLength(0);

    provider.setStatus(accountId, 'enabled');
    expect(await deliver(app, 'account.updated', { id: accountId, status: 'enabled' })).toBe(200);
    await until(() => requestsTo(provider, 'POST', '/payouts').length === 2);
    const asked = requestsTo(provider, 'POST', '/payouts').map(request => request.body as { currency: string });
    expect(asked.map(body => body.currency).sort()).toEqual(['EUR', 'GBP']);
  });
});
