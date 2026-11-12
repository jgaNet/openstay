import { createHmac } from 'node:crypto';
import { Application, createApplication } from '../app';
import { testDatabase } from '../testing/database';
import { FakeProvider, startFakeProvider } from '../payments/fake-provider';
import { WEEKDAYS } from '../payments/payout-schedule';

const PASSWORD = 'correct horse';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const ADMIN = 'admin@example.com';
const DAY_MS = 86_400_000;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};
const CLAIM = { amount: 5000, description: 'The shower did not work for the whole stay.' };

interface Account {
  id: string;
  token: string;
}

/** The six counts the dashboard answers. */
interface Counts {
  bookingsToday: number;
  failedPaymentsToday: number;
  heldPayouts: number;
  openReports: number;
  openClaims: number;
  unansweredTickets: number;
}

const NONE: Counts = {
  bookingsToday: 0,
  failedPaymentsToday: 0,
  heldPayouts: 0,
  openReports: 0,
  openClaims: 0,
  unansweredTickets: 0,
};

let databaseUrl: string;
let provider: FakeProvider;
const started: Application[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
  provider = await startFakeProvider(KEY);
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  await provider.close();
});

/** The date `days` after the machine's today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

/** A server on the database, with OpenStay's clock moved `offsetDays` days from the machine's, and the payment provider. */
async function startAt(offsetDays: number): Promise<Application> {
  const app = await createApplication({
    databaseUrl,
    paymentProviderUrl: provider.url,
    paymentProviderKey: KEY,
    paymentWebhookSecret: SECRET,
    adminEmails: ADMIN,
    jobsIntervalSeconds: 60,
    clockOffsetDays: offsetDays,
  });
  await app.start(0);
  started.push(app);
  return app;
}

/** Stops the server and starts it again on the same database, with the clock moved to `offsetDays`. */
async function moveClock(app: Application, offsetDays: number): Promise<Application> {
  const index = started.indexOf(app);
  if (index < 0) {
    throw new Error('the server was already stopped');
  }
  started.splice(index, 1);
  await app.stop();
  return startAt(offsetDays);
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
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

/** The token of the administrator, signed in. The account is made the first time only. */
async function administrator(app: Application): Promise<string> {
  await send(app, 'POST', '/accounts', { email: ADMIN, password: PASSWORD, roles: ['traveller'] });
  const response = await send(app, 'POST', '/accounts/login', { email: ADMIN, password: PASSWORD });
  return ((await response.json()) as { token: string }).token;
}

/** The dashboard as the administrator reads it now. */
async function counts(app: Application, token: string): Promise<Counts> {
  const response = await send(app, 'GET', '/admin/dashboard', undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Counts;
}

async function published(app: Application, host: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, host.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, host.token)).status).toBe(200);
  return id;
}

/** A three-night booking of the listing, checking in `checkInDays` days after today. Answers its id. */
async function book(app: Application, guest: Account, listingId: string, checkInDays: number): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(checkInDays), checkOut: daysFromToday(checkInDays + 3), guests: 2 },
    guest.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const booked = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
  expect(booked.status).toBe(201);
  return ((await booked.json()) as { id: string }).id;
}

/** The provider's id of the payment OpenStay asked for a booking. */
function providerPaymentOf(bookingId: string): string {
  const payment = [...provider.payments.values()].find(p => p.reference === bookingId);
  expect(payment).toBeDefined();
  return payment!.id;
}

/** A webhook as the provider sends it, signed now. Answers the status the server gives it. */
async function deliver(app: Application, type: string, data: object): Promise<number> {
  const created = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, type, created, data });
  const signature = createHmac('sha256', SECRET).update(`${created}.${body}`).digest('hex');
  const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'provider-signature': `t=${created},v1=${signature}` },
    body,
  });
  return response.status;
}

/** A booking paid through the provider, which says the payment succeeded. Answers the booking's id and its total. */
async function paidStay(
  app: Application,
  guest: Account,
  listingId: string,
  checkInDays: number,
): Promise<{ id: string; paymentId: string; total: number }> {
  const bookingId = await book(app, guest, listingId, checkInDays);
  expect((await send(app, 'POST', `/bookings/${bookingId}/pay`, undefined, guest.token)).status).toBe(201);
  const paymentId = providerPaymentOf(bookingId);
  expect(await deliver(app, 'payment.succeeded', { id: paymentId, status: 'succeeded', fee: 0 })).toBe(200);
  const booking = (await (await send(app, 'GET', `/bookings/${bookingId}`, undefined, guest.token)).json()) as {
    total: number;
  };
  return { id: bookingId, paymentId, total: booking.total };
}

/** A host with a published listing, and a traveller with a stay of it checking in tomorrow. Answers both and the listing's id. */
async function hostAndStay(app: Application) {
  const host = await account(app, 'host@example.com', ['host']);
  const guest = await account(app, 'traveller@example.com', ['traveller']);
  const listingId = await published(app, host);
  return { host, guest, listingId };
}

/** Enables the host's payout account at the provider, as the provider's webhook says so. */
async function enablePayouts(app: Application, host: Account): Promise<void> {
  const opened = await send(app, 'POST', '/hosts/me/payout-account', undefined, host.token);
  expect(opened.status).toBe(201);
  const { id } = (await opened.json()) as { id: string };
  expect(await deliver(app, 'account.updated', { id, status: 'enabled' })).toBe(200);
}

describe('the operations dashboard', () => {
  it('is read by administrators only: signed out is refused (401), anyone else (403), and an empty server counts nothing', async () => {
    const app = await startAt(0);
    const guest = await account(app, 'guest@example.com', ['traveller']);

    expect((await send(app, 'GET', '/admin/dashboard')).status).toBe(401);
    expect((await send(app, 'GET', '/admin/dashboard', undefined, guest.token)).status).toBe(403);

    const token = await administrator(app);
    expect(await counts(app, token)).toEqual(NONE);
  });

  it('counts the bookings made today, confirmed at once or requested, and not those made on an earlier day', async () => {
    const app = await startAt(0);
    const { guest, listingId } = await hostAndStay(app);
    await book(app, guest, listingId, 3);
    const token = await administrator(app);

    expect((await counts(app, token)).bookingsToday).toBe(1);

    const tomorrow = await moveClock(app, 1);
    expect((await counts(tomorrow, token)).bookingsToday).toBe(0);
  });

  it('counts a payment that failed today by a payment.failed webhook once, and not one that failed on an earlier day', async () => {
    const app = await startAt(0);
    const { guest, listingId } = await hostAndStay(app);
    const bookingId = await book(app, guest, listingId, 1);
    expect((await send(app, 'POST', `/bookings/${bookingId}/pay`, undefined, guest.token)).status).toBe(201);
    const paymentId = providerPaymentOf(bookingId);
    const token = await administrator(app);

    expect(await deliver(app, 'payment.failed', { id: paymentId })).toBe(200);
    // The provider sends the same failure again, under another event id: the payment is counted once.
    expect(await deliver(app, 'payment.failed', { id: paymentId })).toBe(200);
    expect((await counts(app, token)).failedPaymentsToday).toBe(1);

    const tomorrow = await moveClock(app, 1);
    expect((await counts(tomorrow, token)).failedPaymentsToday).toBe(0);
  });

  it('holds a booking owed a payout while its host has no enabled payout account, and releases it once enabled', async () => {
    const app = await startAt(0);
    const { host, guest, listingId } = await hostAndStay(app);
    await paidStay(app, guest, listingId, 1);
    // The stay has begun: its check-in day is over, so the booking is owed to its host.
    const begun = await moveClock(app, 2);
    const token = await administrator(begun);

    expect((await counts(begun, token)).heldPayouts).toBe(1);

    await enablePayouts(begun, host);
    expect((await counts(begun, token)).heldPayouts).toBe(0);
  });

  it('holds a booking owed a payout whose payment is disputed open, even once its host has an enabled account', async () => {
    const app = await startAt(0);
    const { host, guest, listingId } = await hostAndStay(app);
    // The stay is paid while its host has no account, so nothing is paid to it yet; then the bank disputes the payment.
    const stay = await paidStay(app, guest, listingId, 1);
    const begun = await moveClock(app, 2);
    const token = await administrator(begun);
    expect(await deliver(begun, 'dispute.created', { id: 'dp_1', payment: stay.paymentId, amount: stay.total })).toBe(
      200,
    );
    expect((await counts(begun, token)).heldPayouts).toBe(1);

    // The account is enabled, but the disputed payment is not paid while its dispute is open: it stays held.
    await enablePayouts(begun, host);
    expect((await counts(begun, token)).heldPayouts).toBe(1);
  });

  it('does not hold a booking that waits only for its host’s weekday', async () => {
    const app = await startAt(0);
    const { host, guest, listingId } = await hostAndStay(app);
    // The host is paid on a weekday other than today's (UTC), and so waits for that weekday, with its account enabled.
    const todayIndex = (new Date(Date.now() + DAY_MS * 2).getUTCDay() + 6) % 7;
    const other = WEEKDAYS[(todayIndex + 1) % 7];
    expect(
      (await send(app, 'PUT', '/hosts/me/payout-schedule', { schedule: 'weekly', weekday: other }, host.token)).status,
    ).toBe(200);
    await enablePayouts(app, host);
    await paidStay(app, guest, listingId, 1);
    const begun = await moveClock(app, 2);
    const token = await administrator(begun);

    expect((await counts(begun, token)).heldPayouts).toBe(0);
  });

  it('counts the reports not yet closed, of listings and of messages, and drops one once closed', async () => {
    const app = await startAt(0);
    const { host, guest, listingId } = await hostAndStay(app);
    const token = await administrator(app);

    const reported = await send(app, 'POST', `/listings/${listingId}/report`, { reason: 'inaccurate' }, guest.token);
    expect(reported.status).toBe(201);
    const reportId = ((await reported.json()) as { id: string }).id;

    const started = await send(app, 'POST', '/conversations', { listingId, text: 'Hello' }, guest.token);
    const conversationId = ((await started.json()) as { id: string }).id;
    const written = await send(app, 'POST', `/conversations/${conversationId}/messages`, { text: 'Hi' }, host.token);
    expect(written.status).toBe(201);
    const messageId = ((await written.json()) as { id: string }).id;
    expect((await send(app, 'POST', `/messages/${messageId}/report`, { reason: 'Rude' }, guest.token)).status).toBe(
      201,
    );

    expect((await counts(app, token)).openReports).toBe(2);

    expect((await send(app, 'POST', `/admin/reports/${reportId}/dismiss`, { note: 'Fine' }, token)).status).toBe(200);
    expect((await counts(app, token)).openReports).toBe(1);
  });

  it('counts the claims waiting for a decision: open and answered, not decided', async () => {
    const app = await startAt(0);
    const { host, guest, listingId } = await hostAndStay(app);
    const bookingId = await book(app, guest, listingId, 1);
    expect((await send(app, 'POST', `/bookings/${bookingId}/declare-paid`, undefined, host.token)).status).toBe(200);
    const stayed = await moveClock(app, 5);
    const token = await administrator(stayed);

    const opened = await send(stayed, 'POST', `/bookings/${bookingId}/claims`, CLAIM, guest.token);
    expect(opened.status).toBe(201);
    const claimId = ((await opened.json()) as { id: string }).id;
    expect((await counts(stayed, token)).openClaims).toBe(1);

    expect(
      (await send(stayed, 'POST', `/claims/${claimId}/answer`, { text: 'Sorry about that' }, host.token)).status,
    ).toBeLessThan(300);
    expect((await counts(stayed, token)).openClaims).toBe(1);

    const decided = await send(
      stayed,
      'POST',
      `/admin/claims/${claimId}/decide`,
      { outcome: 'rejected', note: 'Checked' },
      token,
    );
    expect(decided.status).toBe(200);
    expect((await counts(stayed, token)).openClaims).toBe(0);
  });

  it('counts the support tickets whose status is open: a reply of the user reopens one, an answer of an administrator clears it', async () => {
    const app = await startAt(0);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const token = await administrator(app);

    const opened = await send(app, 'POST', '/support/tickets', { subject: 'Hello', text: 'Help please' }, guest.token);
    expect(opened.status).toBe(201);
    const ticketId = ((await opened.json()) as { id: string }).id;
    expect((await counts(app, token)).unansweredTickets).toBe(1);

    expect(
      (await send(app, 'POST', `/support/tickets/${ticketId}/messages`, { text: 'On it' }, token)).status,
    ).toBeLessThan(300);
    expect((await counts(app, token)).unansweredTickets).toBe(0);

    expect(
      (await send(app, 'POST', `/support/tickets/${ticketId}/messages`, { text: 'One more thing' }, guest.token))
        .status,
    ).toBeLessThan(300);
    expect((await counts(app, token)).unansweredTickets).toBe(1);
  });
});
