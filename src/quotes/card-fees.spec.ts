import { createHmac } from 'node:crypto';
import { createApplication, Application } from '../app';
import { testDatabase, openFixture } from '../testing/database';
import { feeSchedule, FakeProvider, startFakeProvider } from '../payments/fake-provider';
import { PaymentProvider } from '../payments/provider';
import { CardFees, CARD_FEE_LABEL, checkPassThroughCountries } from './card-fees';

const PASSWORD = 'correct horse';
const ADMIN = 'admin@example.com';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const DAY_MS = 86_400_000;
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

interface Line {
  label: string;
  for: string;
  amount: number;
}

interface Booked {
  id: string;
  total: number;
  lines: Line[];
  cancellation?: { by: string; refundable: number };
}

let databaseUrl: string;
const started: Application[] = [];
const providers: FakeProvider[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  for (const provider of providers.splice(0)) {
    await provider.close();
  }
});

/** A fake provider, opened for this test. */
async function providerAt(): Promise<FakeProvider> {
  const provider = await startFakeProvider(KEY);
  providers.push(provider);
  return provider;
}

/** The application, with the provider when one is given, and `ADMIN` as the administrator. */
async function start(provider?: FakeProvider): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    ...(provider === undefined ? {} : { paymentProviderUrl: provider.url, paymentProviderKey: KEY }),
    paymentWebhookSecret: SECRET,
    adminEmails: ADMIN,
    jobsIntervalSeconds: 3600,
  });
  await app.start(0);
  started.push(app);
  return app;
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

const daysFromToday = (days: number) =>
  new Date(Math.floor(Date.now() / DAY_MS) * DAY_MS + days * DAY_MS).toISOString().slice(0, 10);

/** A published listing of the host in `country`. */
async function published(app: Application, owner: Account, country: string): Promise<string> {
  const created = await send(app, 'POST', '/listings', { ...DESCRIPTION, country }, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** A quote for a stay of three nights starting `checkIn` days from today, answering its id. */
async function quoteOf(app: Application, guest: Account, listingId: string, checkIn = 0): Promise<Response> {
  return send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(checkIn), checkOut: daysFromToday(checkIn + 3), guests: 2 },
    guest.token,
  );
}

async function quoted(app: Application, guest: Account, listingId: string, checkIn = 0): Promise<Booked> {
  const response = await quoteOf(app, guest, listingId, checkIn);
  expect(response.status).toBe(201);
  const id = ((await response.json()) as { id: string }).id;
  const read = await send(app, 'GET', `/quotes/${id}`, undefined, guest.token);
  expect(read.status).toBe(200);
  const quote = (await read.json()) as { total: number; lines: Line[] };
  return { id, total: quote.total, lines: quote.lines };
}

async function booked(app: Application, guest: Account, listingId: string, checkIn = 0): Promise<string> {
  const quote = await quoted(app, guest, listingId, checkIn);
  const response = await send(app, 'POST', '/bookings', { quoteId: quote.id }, guest.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function read(app: Application, token: string, id: string): Promise<Booked> {
  const response = await send(app, 'GET', `/bookings/${id}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Booked;
}

/** The card fee line of lines, or `undefined`. */
const cardFeeOf = (lines: Line[]) => lines.find(line => line.label === CARD_FEE_LABEL);

/** The sum of the lines. */
const sumOf = (lines: Line[]) => lines.reduce((sum, line) => sum + line.amount, 0);

/** The webhook body as the provider sends it, signed. */
async function deliver(app: Application, type: string, data: object): Promise<number> {
  const body = JSON.stringify({
    id: `evt_${Math.random().toString(36).slice(2)}`,
    type,
    created: Math.floor(Date.now() / 1000),
    data,
  });
  const t = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex');
  const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` },
    body,
  });
  return response.status;
}

describe('the countries the card fee is passed on in', () => {
  it('are none until an administrator sets them, and any other is refused (422)', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['traveller']);
    expect(await (await send(app, 'GET', '/admin/fee-pass-through', undefined, admin.token)).json()).toEqual({
      countries: [],
    });
    const refused = await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['FR', 'XX'] }, admin.token);
    expect(refused.status).toBe(422);
    expect(await (await send(app, 'GET', '/admin/fee-pass-through', undefined, admin.token)).json()).toEqual({
      countries: [],
    });
  });

  it('are answered in alphabetical order, and setting them replaces the list', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['traveller']);
    const set = await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['US', 'FR', 'ES'] }, admin.token);
    expect(set.status).toBe(200);
    expect(await set.json()).toEqual({ countries: ['ES', 'FR', 'US'] });
    expect(
      await (await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['DE'] }, admin.token)).json(),
    ).toEqual({ countries: ['DE'] });
    expect(await (await send(app, 'GET', '/admin/fee-pass-through', undefined, admin.token)).json()).toEqual({
      countries: ['DE'],
    });
  });

  it('is for an administrator alone: signed out is refused (401), anyone else (403), and nothing is set', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com', ['traveller']);
    expect((await send(app, 'GET', '/admin/fee-pass-through')).status).toBe(401);
    expect((await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['ES'] })).status).toBe(401);
    expect((await send(app, 'GET', '/admin/fee-pass-through', undefined, guest.token)).status).toBe(403);
    expect((await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['ES'] }, guest.token)).status).toBe(403);
    const admin = await account(app, ADMIN, ['traveller']);
    expect(await (await send(app, 'GET', '/admin/fee-pass-through', undefined, admin.token)).json()).toEqual({
      countries: [],
    });
  });

  it('each setting is an entry of the audit log, with the administrator, and no note', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['traveller']);
    await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['ES'] }, admin.token);
    const audit = await send(app, 'GET', '/admin/audit?subjectId=fee-pass-through', undefined, admin.token);
    expect(audit.status).toBe(200);
    expect(await audit.json()).toEqual([
      expect.objectContaining({
        id: expect.any(String),
        at: expect.any(String),
        adminId: admin.id,
        action: 'fee-pass-through-set',
        subjectId: 'fee-pass-through',
        note: null,
      }),
    ]);
  });

  it('checks each country of the list', () => {
    expect(checkPassThroughCountries(['US', 'ES', 'US'])).toEqual(['ES', 'US']);
    expect(() => checkPassThroughCountries(['es'])).toThrow();
    expect(() => checkPassThroughCountries('ES')).toThrow();
  });
});

describe('the provider fee schedule', () => {
  it('answers the fee for an amount in a currency, from the schedule', async () => {
    const provider = await providerAt();
    const client = new PaymentProvider(provider.url, KEY);
    expect(await client.fee(10_000, 'EUR')).toBe(165);
    expect(await client.fee(10_165, 'EUR')).toBe(167);
    expect(await client.fee(10_000, 'JPY')).toBe(180);
    expect(await client.fee(10_000, 'GBP')).toBe(165);
    expect(feeSchedule(10_000, 'EUR')).toBe(165);
  });

  it('a schedule that does not answer is unavailable (424)', async () => {
    const provider = await providerAt();
    provider.mode = 'down';
    await expect(new PaymentProvider(provider.url, KEY).fee(10_000, 'EUR')).rejects.toMatchObject({ statusCode: 424 });
  });
});

describe('the card fee line of a quote', () => {
  it('is the provider fee on the whole payment, last of the lines and in the total, in a listed country', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const admin = await account(app, ADMIN, ['traveller']);
    await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['ES'] }, admin.token);
    const spanish = await published(app, owner, 'ES');
    const french = await published(app, owner, 'FR');

    const withLine = await quoted(app, guest, spanish);
    const without = await quoted(app, guest, french);
    const line = cardFeeOf(withLine.lines)!;
    expect(line).toEqual({ label: 'cardFee', for: 'external', amount: line.amount });
    // The other lines are as they are without a card fee, and the provider keeps exactly the line on the whole total.
    expect(withLine.total - line.amount).toBe(without.total);
    expect(sumOf(withLine.lines)).toBe(withLine.total);
    expect(feeSchedule(withLine.total, 'EUR')).toBe(line.amount);
    expect(without.lines.some(item => item.label === CARD_FEE_LABEL)).toBe(false);
  });

  it('a stay of a listing whose country is not listed has no line, and nothing is asked of the provider', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const admin = await account(app, ADMIN, ['traveller']);
    await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['ES'] }, admin.token);
    const french = await published(app, owner, 'FR');
    const before = provider.requests.length;
    const quote = await quoted(app, guest, french);
    expect(cardFeeOf(quote.lines)).toBeUndefined();
    expect(provider.requests.length).toBe(before);
  });

  it('is refused (409) for a listed country on a server without the provider, and the other countries are unaffected', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const admin = await account(app, ADMIN, ['traveller']);
    await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['ES'] }, admin.token);
    const spanish = await published(app, owner, 'ES');
    const french = await published(app, owner, 'FR');
    expect((await quoteOf(app, guest, spanish)).status).toBe(409);
    expect(cardFeeOf((await quoted(app, guest, french)).lines)).toBeUndefined();
  });

  it('is refused (424) while the provider does not answer its schedule, and kept nothing', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const admin = await account(app, ADMIN, ['traveller']);
    await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['ES'] }, admin.token);
    const spanish = await published(app, owner, 'ES');
    provider.mode = 'down';
    expect((await quoteOf(app, guest, spanish)).status).toBe(424);
    provider.mode = 'ok';
    expect(cardFeeOf(await quoted(app, guest, spanish).then(quote => quote.lines))).toBeDefined();
  });

  it('the line is the smallest c whose fee on the total is c, as the schedule settles it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const admin = await account(app, ADMIN, ['traveller']);
    await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['ES'] }, admin.token);
    const fees = new CardFees(await openFixture(databaseUrl), new PaymentProvider(provider.url, KEY));
    // 10,000 cents: the fee on 10,000 is 165, on 10,165 it is 167, on 10,167 it is 167: the line is 167, the total 10,167.
    expect(await fees.lineFor('ES', 'EUR', 10_000)).toEqual({ label: 'cardFee', for: 'external', amount: 167 });
    expect(await fees.lineFor('FR', 'EUR', 10_000)).toBeUndefined();
  });

  it('a quote keeps its line after the list changes, and a change of dates is priced with the line where the country is listed', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const admin = await account(app, ADMIN, ['traveller']);
    await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['ES'] }, admin.token);
    const spanish = await published(app, owner, 'ES');
    const quote = await quoted(app, guest, spanish);
    const id = await booked(app, guest, spanish, 20);
    await send(app, 'PUT', '/admin/fee-pass-through', { countries: [] }, admin.token);
    expect(cardFeeOf((await read(app, guest.token, id)).lines)).toBeDefined();
    expect(cardFeeOf(quote.lines)).toBeDefined();

    const changed = await send(
      app,
      'POST',
      `/bookings/${id}/change-dates`,
      { checkIn: daysFromToday(20), checkOut: daysFromToday(23) },
      guest.token,
    );
    expect(changed.status).toBe(200);
    expect(cardFeeOf((await read(app, guest.token, id)).lines)).toBeUndefined();
  });
});

describe('paying, refunding and cancelling a booking with the card fee line', () => {
  it('the payment is the total with the line, the provider keeps the line, and the receipt and the costs carry it', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const admin = await account(app, ADMIN, ['traveller']);
    await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['ES'] }, admin.token);
    const spanish = await published(app, owner, 'ES');
    const french = await published(app, owner, 'FR');
    const spanishId = await booked(app, guest, spanish);
    const frenchId = await booked(app, guest, french);
    const spanishBooking = await read(app, guest.token, spanishId);
    const line = cardFeeOf(spanishBooking.lines)!.amount;

    expect((await send(app, 'POST', `/bookings/${spanishId}/pay`, undefined, guest.token)).status).toBe(201);
    expect([...provider.payments.values()].at(-1)!.amount).toBe(spanishBooking.total);
    expect(await deliver(app, 'payment.succeeded', { id: [...provider.payments.values()].at(-1)!.id, fee: line })).toBe(
      200,
    );
    expect((await send(app, 'POST', `/bookings/${frenchId}/pay`, undefined, guest.token)).status).toBe(201);
    const frenchFee = feeSchedule((await read(app, guest.token, frenchId)).total, 'EUR');
    expect(
      await deliver(app, 'payment.succeeded', { id: [...provider.payments.values()].at(-1)!.id, fee: frenchFee }),
    ).toBe(200);

    const receipts = (await (await send(app, 'GET', '/receipts/mine', undefined, guest.token)).json()) as {
      bookingId: string;
      kind: string;
      cardFee: number;
    }[];
    expect(receipts.find(receipt => receipt.bookingId === spanishId)).toEqual(
      expect.objectContaining({ kind: 'payment', cardFee: line }),
    );
    expect(receipts.find(receipt => receipt.bookingId === frenchId)).toEqual(
      expect.objectContaining({ kind: 'payment', cardFee: 0 }),
    );

    const month = new Date().toISOString().slice(0, 7);
    const costs = (await (
      await send(app, 'GET', `/admin/payment-costs?month=${month}`, undefined, admin.token)
    ).json()) as {
      provider: { fees: number; boreByHost: number; boreByOpenStay: number; boreByTraveller: number };
    };
    expect(costs.provider.boreByTraveller).toBe(line);
    expect(costs.provider.boreByHost).toBe(frenchFee);
    expect(costs.provider.fees).toBe(line + frenchFee);
    expect(costs.provider.boreByHost + costs.provider.boreByOpenStay + costs.provider.boreByTraveller).toBe(
      costs.provider.fees,
    );
  });

  it('no refund takes the line back: a host refund of the total is refused, and of the total less the line is kept', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const admin = await account(app, ADMIN, ['traveller']);
    await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['ES'] }, admin.token);
    const spanish = await published(app, owner, 'ES');
    const id = await booked(app, guest, spanish);
    const { total, lines } = await read(app, guest.token, id);
    await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token);
    const paid = [...provider.payments.values()].at(-1)!;
    await deliver(app, 'payment.succeeded', { id: paid.id, fee: cardFeeOf(lines)!.amount });

    const refund = (amount: number) =>
      send(app, 'POST', `/bookings/${id}/refunds`, { amount, reason: 'a change of plan' }, owner.token);
    expect((await refund(total)).status).toBe(409);
    expect((await refund(total - cardFeeOf(lines)!.amount)).status).toBe(201);
    expect((await refund(1)).status).toBe(409);
  });

  it('a cancellation leaves the line out, whoever cancels', async () => {
    const provider = await providerAt();
    const app = await start(provider);
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const admin = await account(app, ADMIN, ['traveller']);
    await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['ES'] }, admin.token);
    const spanish = await published(app, owner, 'ES');
    const byHost = await booked(app, guest, spanish, 10);
    const byTraveller = await booked(app, guest, spanish, 20);
    const hostRead = await read(app, guest.token, byHost);
    const line = cardFeeOf(hostRead.lines)!.amount;

    expect((await send(app, 'POST', `/bookings/${byHost}/cancel`, undefined, owner.token)).status).toBe(200);
    expect((await read(app, guest.token, byHost)).cancellation?.refundable).toBe(hostRead.total - line);

    // Moderate: a stay cancelled five days or more ahead gives the rest back, the card fee left out.
    const travellerRead = await read(app, guest.token, byTraveller);
    expect((await send(app, 'POST', `/bookings/${byTraveller}/cancel`, undefined, guest.token)).status).toBe(200);
    expect((await read(app, guest.token, byTraveller)).cancellation?.refundable).toBe(
      travellerRead.total - cardFeeOf(travellerRead.lines)!.amount,
    );
  });
});

describe('the payout of a booking with the card fee line', () => {
  it('pays the host what was paid less the provider fee, which is the line: every other line in full', async () => {
    const provider = await providerAt();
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
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const admin = await account(app, ADMIN, ['traveller']);
    await send(app, 'PUT', '/admin/fee-pass-through', { countries: ['ES'] }, admin.token);
    const spanish = await published(app, owner, 'ES');
    const id = await booked(app, guest, spanish);
    const { total, lines } = await read(app, guest.token, id);
    const line = cardFeeOf(lines)!.amount;

    const opened = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);
    expect(opened.status).toBe(201);
    const accountId = ((await opened.json()) as { id: string }).id;
    provider.setStatus(accountId, 'enabled');
    expect(await deliver(app, 'account.updated', { id: accountId, status: 'enabled' })).toBe(200);

    expect((await send(app, 'POST', `/bookings/${id}/pay`, undefined, guest.token)).status).toBe(201);
    const paid = [...provider.payments.values()].at(-1)!;
    expect(await deliver(app, 'payment.succeeded', { id: paid.id, fee: line })).toBe(200);

    const deadline = Date.now() + 5000;
    while (provider.payouts.size === 0 && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    const payouts = [...provider.payouts.values()];
    expect(payouts).toEqual([expect.objectContaining({ account: accountId, reference: id, amount: total - line })]);
  });
});
