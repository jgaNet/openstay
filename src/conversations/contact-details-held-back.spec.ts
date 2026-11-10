import { createHmac } from 'node:crypto';
import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';
import { FakeProvider, startFakeProvider } from '../payments/fake-provider';

const PASSWORD = 'correct horse';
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
const HIDDEN_EMAIL = 'anna.b@mail.example.com';
const IBAN = 'FR76 3000 6000 0112 3456 7890 189';

interface Account {
  id: string;
  email: string;
  token: string;
}

interface ConversationView {
  messages: { id: string; senderId: string; text: string; masked: boolean }[];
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

async function start(withProvider = false): Promise<{ app: Application; provider?: FakeProvider }> {
  let provider: FakeProvider | undefined;
  const options: Record<string, string> = {};
  if (withProvider) {
    provider = await startFakeProvider(KEY);
    providers.push(provider);
    Object.assign(options, { paymentProviderUrl: provider.url, paymentProviderKey: KEY, paymentWebhookSecret: SECRET });
  }
  const app = await createApplication({ databaseUrl, ...options });
  await app.start(0);
  started.push(app);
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

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, email, token };
}

const host = (app: Application) => account(app, 'host@example.com', ['host']);
const traveller = (app: Application) => account(app, 'traveller@example.com', ['traveller']);

async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** A confirmed booking of the traveller at the listing, for the nights from `from` to `to` from today. */
async function bookingOf(app: Application, guest: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    guest.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** The conversation of the traveller and the listing, started with a first message from `from`. */
async function conversationWith(app: Application, from: Account, listingId: string, text: string): Promise<string> {
  const response = await send(app, 'POST', '/conversations', { listingId, text }, from.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function say(app: Application, id: string, from: Account, text: string): Promise<void> {
  expect((await send(app, 'POST', `/conversations/${id}/messages`, { text }, from.token)).status).toBe(201);
}

async function read(app: Application, id: string, viewer: Account): Promise<ConversationView> {
  const response = await send(app, 'GET', `/conversations/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as ConversationView;
}

const declare = (app: Application, bookingId: string, by: Account) =>
  send(app, 'POST', `/bookings/${bookingId}/declare-paid`, undefined, by.token);

/** A webhook body as the provider sends it, signed with the secret the server was given. */
function signed(body: string): Record<string, string> {
  const t = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex');
  return { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` };
}

async function deliver(app: Application, type: string, data: object): Promise<number> {
  const body = JSON.stringify({
    id: `evt_${Math.random().toString(36).slice(2)}`,
    type,
    created: Math.floor(Date.now() / 1000),
    data,
  });
  const response = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
    method: 'POST',
    headers: signed(body),
    body,
  });
  return response.status;
}

describe('contact details in a conversation are held back until a booking is paid', () => {
  it('holds back the email addresses and phone numbers from everyone but the sender, and says so per message', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await bookingOf(app, guest, listingId);
    const id = await conversationWith(app, guest, listingId, `Mail ${HIDDEN_EMAIL} or call 0612345678`);
    await say(app, id, guest, 'Nothing to hide here');

    const asHost = await read(app, id, owner);
    expect(asHost.messages).toEqual([
      expect.objectContaining({ senderId: guest.id, text: 'Mail [hidden] or call [hidden]', masked: true }),
      expect.objectContaining({ senderId: guest.id, text: 'Nothing to hide here', masked: false }),
    ]);

    const asSender = await read(app, id, guest);
    expect(asSender.messages).toEqual([
      expect.objectContaining({ text: `Mail ${HIDDEN_EMAIL} or call 0612345678`, masked: false }),
      expect.objectContaining({ text: 'Nothing to hide here', masked: false }),
    ]);
  });

  it('holds back an IBAN in the host’s message from the traveller, and not from the host who wrote it', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await bookingOf(app, guest, listingId);
    const id = await conversationWith(app, guest, listingId, 'Hello');
    await say(app, id, owner, `Pay to ${IBAN}`);

    const asTraveller = await read(app, id, guest);
    expect(asTraveller.messages[1]).toMatchObject({ senderId: owner.id, text: 'Pay to [hidden]', masked: true });
    const asHost = await read(app, id, owner);
    expect(asHost.messages[1]).toMatchObject({ text: `Pay to ${IBAN}`, masked: false });
  });

  it('holds the details back from the viewer of the listing’s organisation too', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const viewer = await account(app, 'viewer@example.com', ['traveller']);
    const organisation = await send(app, 'POST', '/organisations', { name: 'Lisbon stays' }, owner.token);
    const { id: orgId } = (await organisation.json()) as { id: string };
    expect(
      (await send(app, 'POST', `/organisations/${orgId}/members`, { email: viewer.email, role: 'viewer' }, owner.token))
        .status,
    ).toBe(201);
    const listingId = await published(app, owner);
    expect(
      (await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId: orgId }, owner.token))
        .status,
    ).toBe(200);
    await bookingOf(app, guest, listingId);
    const id = await conversationWith(app, guest, listingId, `Mail ${HIDDEN_EMAIL}`);

    expect((await read(app, id, viewer)).messages[0]).toMatchObject({ text: 'Mail [hidden]', masked: true });
  });

  it('shows every message in full, the earlier ones too, once a booking the host declared paid is paid', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookingOf(app, guest, listingId);
    const id = await conversationWith(app, guest, listingId, `Mail ${HIDDEN_EMAIL}`);
    expect((await read(app, id, owner)).messages[0]).toMatchObject({ text: 'Mail [hidden]', masked: true });

    expect((await declare(app, bookingId, owner)).status).toBe(200);

    expect((await read(app, id, owner)).messages[0]).toMatchObject({ text: `Mail ${HIDDEN_EMAIL}`, masked: false });
    expect((await read(app, id, guest)).messages[0]).toMatchObject({ text: `Mail ${HIDDEN_EMAIL}`, masked: false });
  });

  it('shows every message in full once the provider says the payment succeeded, and not while it is pending', async () => {
    const { app } = await start(true);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookingOf(app, guest, listingId);
    const id = await conversationWith(app, guest, listingId, `Mail ${HIDDEN_EMAIL}`);

    const paid = await send(app, 'POST', `/bookings/${bookingId}/pay`, undefined, guest.token);
    expect(paid.status).toBe(201);
    const { paymentId } = (await paid.json()) as { paymentId: string };
    expect((await read(app, id, owner)).messages[0]).toMatchObject({ text: 'Mail [hidden]', masked: true });

    expect(await deliver(app, 'payment.succeeded', { id: paymentId, status: 'succeeded', fee: 0 })).toBe(200);

    expect((await read(app, id, owner)).messages[0]).toMatchObject({ text: `Mail ${HIDDEN_EMAIL}`, masked: false });
  });

  it('keeps the conversation in full after the paid booking is cancelled', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const bookingId = await bookingOf(app, guest, listingId);
    const id = await conversationWith(app, guest, listingId, `Mail ${HIDDEN_EMAIL}`);
    expect((await declare(app, bookingId, owner)).status).toBe(200);

    expect((await send(app, 'POST', `/bookings/${bookingId}/cancel`, undefined, guest.token)).status).toBe(200);

    expect((await read(app, id, owner)).messages[0]).toMatchObject({ text: `Mail ${HIDDEN_EMAIL}`, masked: false });
  });

  it('unlocks with any paid booking of the traveller for the listing, but not with one of another listing or traveller', async () => {
    const { app } = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const stranger = await account(app, 'stranger@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const otherListingId = await published(app, owner);
    const unpaid = await bookingOf(app, guest, listingId, 10, 13);
    const elsewhere = await bookingOf(app, guest, otherListingId, 10, 13);
    const strangersBooking = await bookingOf(app, stranger, listingId, 20, 23);
    const id = await conversationWith(app, guest, listingId, `Mail ${HIDDEN_EMAIL}`);

    expect((await declare(app, elsewhere, owner)).status).toBe(200);
    expect((await declare(app, strangersBooking, owner)).status).toBe(200);
    expect((await read(app, id, owner)).messages[0]).toMatchObject({ text: 'Mail [hidden]', masked: true });

    expect((await send(app, 'POST', `/bookings/${unpaid}/cancel`, undefined, guest.token)).status).toBe(200);
    const second = await bookingOf(app, guest, listingId, 30, 33);
    expect((await declare(app, second, owner)).status).toBe(200);
    expect((await read(app, id, owner)).messages[0]).toMatchObject({ text: `Mail ${HIDDEN_EMAIL}`, masked: false });
  });
});
