import { createHmac } from 'node:crypto';
import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';
import { FakeProvider, startFakeProvider } from './fake-provider';

const PASSWORD = 'correct horse';
const KEY = 'sk_test_key';
const SECRET = 'whsec_test_secret';
const DAY_MS = 86_400_000;
const PAYMENT_ENV = [
  'PAYMENT_PROVIDER_URL',
  'PAYMENT_PROVIDER_KEY',
  'PAYMENT_WEBHOOK_SECRET',
  'PAYMENT_TTL_SECONDS',
  'JOBS_INTERVAL_SECONDS',
  'TRANSFER_CONFIRM_DAYS',
  'CLOCK_OFFSET_DAYS',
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
  email: string;
}

interface Payment {
  status: string;
  amount: number;
  fee: number;
  refunded: number;
  dueBy: string;
  verified: boolean;
}

interface BookingBody {
  id: string;
  status: string;
  total: number;
  payment: Payment | null;
  refund?: { amount: number; status: string };
}

interface HistoryEntry {
  status: string;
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
const nowSeconds = () => Math.floor(Date.now() / 1000);

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

interface StartOptions {
  paymentTtlSeconds?: number;
  jobsIntervalSeconds?: number;
  paymentProviderUrl?: string;
  paymentProviderKey?: string;
  paymentWebhookSecret?: string;
  clockOffsetDays?: number;
  transferConfirmDays?: number;
}

async function start(options: StartOptions = {}): Promise<Application> {
  const app = await createApplication({ databaseUrl, ...options });
  await app.start(0);
  started.push(app);
  return app;
}

/** A started server with a provider and a webhook secret, the way payments are set up on a server. */
async function withPayments(options: StartOptions = {}): Promise<{ app: Application; provider: FakeProvider }> {
  const provider = await startFakeProvider(KEY);
  providers.push(provider);
  const app = await start({
    paymentProviderUrl: provider.url,
    paymentProviderKey: KEY,
    paymentWebhookSecret: SECRET,
    ...options,
  });
  return { app, provider };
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
  return { id, token, email };
}

const host = (app: Application) => account(app, 'host@example.com', ['host']);
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);

/** A published listing of the host, in the booking mode given (`instant` until the host says otherwise). */
async function published(app: Application, owner: Account, mode: 'instant' | 'request' = 'instant'): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  if (mode !== 'instant') {
    expect((await send(app, 'PUT', `/listings/${id}/booking-mode`, { mode }, owner.token)).status).toBe(200);
  }
  return id;
}

/** Books the stay from `from` to `to`, days from now, and answers the booking's id, expecting it to be made. */
async function bookingOf(app: Application, booker: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    booker.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, booker.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function read(app: Application, id: string, viewer: Account): Promise<BookingBody> {
  const response = await send(app, 'GET', `/bookings/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as BookingBody;
}

const declare = (app: Application, id: string, by: Account) =>
  send(app, 'POST', `/bookings/${id}/declare-paid`, undefined, by.token);

const pay = (app: Application, id: string, payer: Account) =>
  send(app, 'POST', `/bookings/${id}/pay`, undefined, payer.token);

/** A webhook body as the provider sends it: an event of the type, about the data, created now. */
function eventBody(type: string, data: object): string {
  return JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, type, created: nowSeconds(), data });
}

/** The headers the provider sends with a body: its signature over `<t>.<body>`, keyed with the secret. */
function signed(body: string): Record<string, string> {
  const t = nowSeconds();
  const signature = createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex');
  return { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` };
}

async function deliver(app: Application, type: string, data: object): Promise<number> {
  const body = eventBody(type, data);
  const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
    method: 'POST',
    headers: signed(body),
    body,
  });
  return response.status;
}

/** The provider's account is enabled, and the provider says so by its webhook. */
async function enable(app: Application, provider: FakeProvider, accountId: string): Promise<void> {
  provider.setStatus(accountId, 'enabled');
  expect(await deliver(app, 'account.updated', { id: accountId, status: 'enabled' })).toBe(200);
}

/** The host's payout account, opened at the provider. */
async function openAccount(app: Application, owner: Account): Promise<string> {
  const opened = await send(app, 'POST', '/hosts/me/payout-account', undefined, owner.token);
  expect(opened.status).toBe(201);
  return ((await opened.json()) as { id: string }).id;
}

async function historyOf(app: Application, id: string, viewer: Account): Promise<HistoryEntry[]> {
  const response = await send(app, 'GET', `/bookings/${id}/history`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as HistoryEntry[];
}

interface TransferBody {
  status: string;
  proof: { id: string; name: string; type: string; size: number };
  at: string;
}

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n', 'ascii'), Buffer.from([0, 1, 2, 3, 255])]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]);
const MAX_BYTES = 5_242_880;

async function sendProof(app: Application, id: string, by: Account, name: string, content: Buffer) {
  return fetch(`${app.address}/${app.apiPrefix}/bookings/${id}/transfer-proof?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${by.token}` },
    body: new Uint8Array(content),
  });
}

async function proofSent(app: Application, id: string, by: Account, name = 'receipt.pdf', content: Buffer = PDF) {
  const response = await sendProof(app, id, by, name, content);
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; type: string; size: number };
}

const confirm = (app: Application, id: string, by: Account) =>
  send(app, 'POST', `/bookings/${id}/transfer/confirm`, undefined, by.token);

const contest = (app: Application, id: string, by: Account, reason: unknown = 'nothing arrived') =>
  send(app, 'POST', `/bookings/${id}/transfer/contest`, { reason }, by.token);

const download = (app: Application, id: string, by: Account) =>
  send(app, 'GET', `/bookings/${id}/transfer-proof`, undefined, by.token);

async function transferOf(app: Application, id: string, viewer: Account): Promise<TransferBody | null | undefined> {
  return ((await read(app, id, viewer)).payment as (Payment & { transfer?: TransferBody | null }) | null)?.transfer;
}

/** Waits until `check` holds, for up to 3 seconds. */
async function eventually(check: () => Promise<boolean>): Promise<void> {
  for (let tries = 0; tries < 60; tries++) {
    if (await check()) return;
    await pause(50);
  }
  throw new Error('the condition never held');
}

/** A host, a traveller and a confirmed booking of the traveller's at the host's listing. */
async function setUp(app: Application) {
  const owner = await host(app);
  const guest = await traveller(app);
  const listingId = await published(app, owner);
  const id = await bookingOf(app, guest, listingId);
  return { owner, guest, listingId, id };
}

/** An organisation of the owner's with a manager and a viewer, holding the listing. */
async function organised(app: Application, owner: Account, listingId: string) {
  const manager = await account(app, 'manager@example.com', ['host']);
  const viewer = await account(app, 'viewer@example.com', ['host']);
  const orgResponse = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token);
  expect(orgResponse.status).toBe(201);
  const orgId = ((await orgResponse.json()) as { id: string }).id;
  for (const [member, role] of [
    [manager, 'manager'],
    [viewer, 'viewer'],
  ] as const) {
    const added = await send(
      app,
      'POST',
      `/organisations/${orgId}/members`,
      { email: member.email, role },
      owner.token,
    );
    expect(added.status).toBe(201);
  }
  const moved = await send(
    app,
    'POST',
    `/listings/${listingId}/move-to-organisation`,
    { organisationId: orgId },
    owner.token,
  );
  expect(moved.status).toBe(200);
  return { manager, viewer };
}

describe('a traveller sends a proof of a transfer', () => {
  it('answers the proof, and the payment shows the transfer as proof-sent, to the traveller and the host', async () => {
    const { app } = await withPayments();
    const { owner, guest, id } = await setUp(app);
    expect(await transferOf(app, id, guest)).toBeNull();

    const before = Date.now();
    const proof = await proofSent(app, id, guest, 'virement.pdf');
    expect(proof).toEqual({ id: expect.any(String), type: 'application/pdf', size: PDF.length });

    const transfer = await transferOf(app, id, guest);
    expect(transfer).toEqual({
      status: 'proof-sent',
      proof: { id: proof.id, name: 'virement.pdf', type: 'application/pdf', size: PDF.length },
      at: expect.any(String),
    });
    expect(Date.parse(transfer!.at)).toBeGreaterThanOrEqual(before - 1000);
    expect(await transferOf(app, id, owner)).toEqual(transfer);
    const payment = (await read(app, id, guest)).payment!;
    expect(payment.status).toBe('due');
    expect(payment.verified).toBe(false);
  });

  it('recognises the type by its first bytes, not by its name', async () => {
    const { app } = await withPayments();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const files: [Buffer, string][] = [
      [JPEG, 'image/jpeg'],
      [PNG, 'image/png'],
      [PDF, 'application/pdf'],
    ];
    for (const [index, [content, type]] of files.entries()) {
      const guest = await traveller(app, `t${index}@example.com`);
      const id = await bookingOf(app, guest, listingId, 10 + index * 5, 12 + index * 5);
      expect(await proofSent(app, id, guest, 'proof.txt', content)).toMatchObject({ type, size: content.length });
    }
  });

  it('refuses (422) a file of another type, an empty one, a name of 0 or more than 255 characters; over 5 MB is refused (413)', async () => {
    const { app } = await withPayments();
    const { guest, id } = await setUp(app);
    expect((await sendProof(app, id, guest, 'proof.pdf', Buffer.from('GIF89a....'))).status).toBe(422);
    expect((await sendProof(app, id, guest, 'proof.pdf', Buffer.alloc(0))).status).toBe(422);
    expect((await sendProof(app, id, guest, '', PDF)).status).toBe(422);
    expect((await sendProof(app, id, guest, 'n'.repeat(256), PDF)).status).toBe(422);
    const tooBig = await sendProof(app, id, guest, 'big.png', Buffer.concat([PNG, Buffer.alloc(MAX_BYTES)]));
    expect(tooBig.status).toBe(413);
    expect(await transferOf(app, id, guest)).toBeNull();

    // A name of exactly 255 characters, and a file of exactly 5 MB, are taken.
    const exact = Buffer.concat([PNG, Buffer.alloc(MAX_BYTES - PNG.length)]);
    expect(await proofSent(app, id, guest, 'n'.repeat(255), exact)).toMatchObject({ size: MAX_BYTES });
  });

  it('refuses a second proof (409), the host or a stranger (403, 404), and a payment that is not due (409)', async () => {
    const { app } = await withPayments();
    const { owner, guest, listingId, id } = await setUp(app);
    const stranger = await traveller(app, 'stranger@example.com');
    expect((await sendProof(app, id, owner, 'p.pdf', PDF)).status).toBe(403);
    expect((await sendProof(app, id, stranger, 'p.pdf', PDF)).status).toBe(404);
    await proofSent(app, id, guest);
    expect((await sendProof(app, id, guest, 'again.pdf', PDF)).status).toBe(409);

    const declaredId = await bookingOf(app, guest, listingId, 20, 22);
    expect((await declare(app, declaredId, owner)).status).toBe(200);
    expect((await sendProof(app, declaredId, guest, 'p.pdf', PDF)).status).toBe(409);

    const pendingId = await bookingOf(app, guest, listingId, 30, 32);
    expect((await pay(app, pendingId, guest)).status).toBe(201);
    expect((await sendProof(app, pendingId, guest, 'p.pdf', PDF)).status).toBe(409);
  });

  it('refuses paying through the provider (409) while the transfer waits for the host', async () => {
    const { app } = await withPayments();
    const { guest, id } = await setUp(app);
    await proofSent(app, id, guest);
    expect((await pay(app, id, guest)).status).toBe(409);
  });
});

describe('the proof file', () => {
  it('is downloaded byte for byte with its type by the traveller, the host, a manager and a viewer; anyone else gets 404', async () => {
    const { app } = await withPayments();
    const { owner, guest, listingId, id } = await setUp(app);
    const { manager, viewer } = await organised(app, owner, listingId);
    const stranger = await traveller(app, 'stranger@example.com');
    expect((await download(app, id, guest)).status).toBe(404);

    await proofSent(app, id, guest, 'scan.png', PNG);
    for (const reader of [guest, owner, manager, viewer]) {
      const response = await download(app, id, reader);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('image/png');
      expect(Buffer.from(await response.arrayBuffer())).toEqual(PNG);
    }
    expect((await download(app, id, stranger)).status).toBe(404);
    expect((await download(app, 'no-such-booking', guest)).status).toBe(404);
  });
});

describe('the host confirms the transfer', () => {
  it('declares the payment, never verified, and the transfer reads confirmed-by-host', async () => {
    const { app } = await withPayments();
    const { owner, guest, id } = await setUp(app);
    const proof = await proofSent(app, id, guest);

    const response = await confirm(app, id, owner);
    expect(response.status).toBe(200);
    const body = (await response.json()) as BookingBody & { payment: Payment & { transfer: TransferBody } };
    expect(body.payment).toEqual({
      status: 'declared',
      amount: body.total,
      fee: 0,
      refunded: 0,
      dueBy: expect.any(String),
      verified: false,
      disputed: false,
      transfer: {
        status: 'confirmed-by-host',
        proof: expect.objectContaining({ id: proof.id }),
        at: expect.any(String),
      },
    });
    expect((await read(app, id, guest)).payment).toEqual(body.payment);
    expect((await pay(app, id, guest)).status).toBe(409);
    // Neither decided again.
    expect((await confirm(app, id, owner)).status).toBe(409);
    expect((await contest(app, id, owner)).status).toBe(409);
  });

  it('is done by a manager too; the traveller and a viewer are refused (403), a stranger sees nothing (404)', async () => {
    const { app } = await withPayments();
    const { owner, guest, listingId, id } = await setUp(app);
    const { manager, viewer } = await organised(app, owner, listingId);
    const stranger = await traveller(app, 'stranger@example.com');
    await proofSent(app, id, guest);
    expect((await confirm(app, id, guest)).status).toBe(403);
    expect((await confirm(app, id, viewer)).status).toBe(403);
    expect((await contest(app, id, viewer)).status).toBe(403);
    expect((await confirm(app, id, stranger)).status).toBe(404);
    expect((await confirm(app, id, manager)).status).toBe(200);
    expect((await transferOf(app, id, guest))?.status).toBe('confirmed-by-host');
  });

  it('is refused (409) while no proof was sent', async () => {
    const { app } = await withPayments();
    const { owner, id } = await setUp(app);
    expect((await confirm(app, id, owner)).status).toBe(409);
    expect((await contest(app, id, owner)).status).toBe(409);
  });

  it('gives no payout to its host', async () => {
    const { app, provider } = await withPayments();
    const owner = await host(app);
    const guest = await traveller(app);
    const accountId = await openAccount(app, owner);
    await enable(app, provider, accountId);
    const id = await bookingOf(app, guest, await published(app, owner), 0, 3);
    await proofSent(app, id, guest);
    expect((await confirm(app, id, owner)).status).toBe(200);

    expect(await deliver(app, 'payment.failed', { id: 'pay_unknown', reason: 'declined' })).toBe(200);
    await pause(300);
    expect(provider.requests.filter(request => request.path === '/payouts')).toEqual([]);
  });
});

describe('the host contests the transfer', () => {
  it('leaves the payment due under its original dueBy, and the transfer reads contested', async () => {
    const { app } = await withPayments();
    const { owner, guest, id } = await setUp(app);
    const dueBy = (await read(app, id, guest)).payment!.dueBy;
    await proofSent(app, id, guest);

    const response = await contest(app, id, owner, 'no money arrived');
    expect(response.status).toBe(200);
    const payment = ((await response.json()) as BookingBody).payment as Payment & { transfer: TransferBody };
    expect(payment.status).toBe('due');
    expect(payment.dueBy).toBe(dueBy);
    expect(payment.transfer.status).toBe('contested');

    // The traveller may pay through the provider now; the transfer still reads contested.
    expect((await pay(app, id, guest)).status).toBe(201);
    expect((await transferOf(app, id, guest))?.status).toBe('contested');
    expect((await confirm(app, id, owner)).status).toBe(409);
  });

  it('refuses a reason of 0 or more than 500 characters (400), and takes 500', async () => {
    const { app } = await withPayments();
    const { owner, guest, id } = await setUp(app);
    await proofSent(app, id, guest);
    expect((await contest(app, id, owner, '')).status).toBe(400);
    expect((await contest(app, id, owner, 'r'.repeat(501))).status).toBe(400);
    expect((await contest(app, id, owner, 42)).status).toBe(400);
    expect((await contest(app, id, owner, 'r'.repeat(500))).status).toBe(200);
  });

  it('keeps the transfer when the traveller then pays through the provider: paid, verified, transfer contested', async () => {
    const { app, provider } = await withPayments();
    const { owner, guest, id } = await setUp(app);
    await proofSent(app, id, guest);
    expect((await contest(app, id, owner)).status).toBe(200);
    const paid = await pay(app, id, guest);
    const { paymentId } = (await paid.json()) as { paymentId: string };
    expect(provider).toBeDefined();
    expect(await deliver(app, 'payment.succeeded', { id: paymentId, fee: 100 })).toBe(200);
    const payment = (await read(app, id, guest)).payment as Payment & { transfer: TransferBody };
    expect(payment.status).toBe('paid');
    expect(payment.verified).toBe(true);
    expect(payment.transfer.status).toBe('contested');
  });
});

describe('time and the transfer', () => {
  it('a booking past its dueBy does not lapse while the proof waits, and lapses at the next sweep once contested', async () => {
    const first = await withPayments();
    const { owner, guest, id } = await setUp(first.app);
    await proofSent(first.app, id, guest);
    await first.app.stop();

    // A day later the deadline has passed: the sweep at start leaves the booking alone.
    const { app } = await withPayments({ clockOffsetDays: 1, jobsIntervalSeconds: 1 });
    await pause(1500);
    expect((await read(app, id, guest)).status).toBe('confirmed');
    expect((await read(app, id, guest)).payment?.status).toBe('due');

    expect((await contest(app, id, owner)).status).toBe(200);
    await eventually(async () => (await read(app, id, guest)).status === 'lapsed');
    expect((await read(app, id, guest)).payment).toBeNull();
    expect((await historyOf(app, id, guest)).map(entry => entry.status)).toContain('lapsed');
  });

  it('a contested booking past its dueBy, paid through the provider before the sweep, stays confirmed and paid', async () => {
    const first = await withPayments();
    const { owner, guest, id } = await setUp(first.app);
    await proofSent(first.app, id, guest);
    await first.app.stop();

    // The next sweep is an hour away: the payment succeeds before it.
    const { app } = await withPayments({ clockOffsetDays: 1, jobsIntervalSeconds: 3600 });
    expect((await contest(app, id, owner)).status).toBe(200);
    const contested = await read(app, id, guest);
    expect(contested.status).toBe('confirmed');
    expect(contested.payment?.status).toBe('due');
    const paid = await pay(app, id, guest);
    expect(paid.status).toBe(201);
    const { paymentId } = (await paid.json()) as { paymentId: string };
    expect(await deliver(app, 'payment.succeeded', { id: paymentId, fee: 100 })).toBe(200);
    await pause(300);
    const booking = await read(app, id, guest);
    expect(booking.status).toBe('confirmed');
    expect(booking.payment?.status).toBe('paid');
    expect(booking.payment?.verified).toBe(true);
  });

  it('a booking confirmed from a proof after its dueBy never lapses', async () => {
    const first = await withPayments();
    const { owner, guest, id } = await setUp(first.app);
    await proofSent(first.app, id, guest);
    await first.app.stop();

    const { app } = await withPayments({ clockOffsetDays: 1, jobsIntervalSeconds: 1 });
    expect((await confirm(app, id, owner)).status).toBe(200);
    await pause(1500);
    const booking = await read(app, id, guest);
    expect(booking.status).toBe('confirmed');
    expect(booking.payment?.status).toBe('declared');
  });

  it(`reads unconfirmed once TRANSFER_CONFIRM_DAYS have passed since the proof, and may still be decided`, async () => {
    const first = await withPayments();
    const { owner, guest, listingId, id } = await setUp(first.app);
    const other = await bookingOf(first.app, guest, listingId, 20, 22);
    await proofSent(first.app, id, guest);
    await proofSent(first.app, other, guest);
    await first.app.stop();

    // Six days later it still waits; it reads unconfirmed once seven have passed (the default), and a shorter setting shortens it.
    const six = await withPayments({ clockOffsetDays: 6 });
    expect((await transferOf(six.app, id, guest))?.status).toBe('proof-sent');
    await six.app.stop();
    const shorter = await withPayments({ clockOffsetDays: 2, transferConfirmDays: 2 });
    expect((await transferOf(shorter.app, id, guest))?.status).toBe('unconfirmed');
    await shorter.app.stop();

    const { app } = await withPayments({ clockOffsetDays: 7, jobsIntervalSeconds: 1 });
    expect((await transferOf(app, id, guest))?.status).toBe('unconfirmed');
    await pause(1500);
    expect((await read(app, id, guest)).status).toBe('confirmed');
    expect((await pay(app, id, guest)).status).toBe(409);

    expect((await confirm(app, id, owner)).status).toBe(200);
    expect((await transferOf(app, id, guest))?.status).toBe('confirmed-by-host');
    expect((await contest(app, other, owner)).status).toBe(200);
    expect((await transferOf(app, other, guest))?.status).toBe('contested');
  });

  it('refuses a TRANSFER_CONFIRM_DAYS that is not a whole number of days, at least 1', async () => {
    await expect(createApplication({ databaseUrl, transferConfirmDays: 0 })).rejects.toThrow('TRANSFER_CONFIRM_DAYS');
    await expect(createApplication({ databaseUrl, transferConfirmDays: 1.5 })).rejects.toThrow('TRANSFER_CONFIRM_DAYS');
  });
});
