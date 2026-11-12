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

interface Account {
  id: string;
  email: string;
  token: string;
}

/** The export as the route answers it, with the fields the tests read. */
interface Exported {
  account: { id: string; email: string; roles: string[] };
  bookings: {
    id: string;
    listingId: string;
    status: string;
    lines: unknown[];
    total: number;
    payment: unknown;
    history: { status: string; by: string | null; at: string }[];
    conditions: { version: number; by: string; checkIn: string }[];
    contact?: unknown;
  }[];
  quotes: { id: string; listingId: string; lines: unknown[]; houseRules: unknown }[];
  holds: { id: string; listingId: string }[];
  favourites: { id: string }[];
  receipts: { number: number; kind: string; bookingId: string; amount: number }[];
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

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

async function start(settings: Record<string, unknown> = {}): Promise<Application> {
  const app = await createApplication({ databaseUrl, jobsIntervalSeconds: 60, ...settings });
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
  return { id, email, token };
}

async function published(app: Application, owner: Account, title = DESCRIPTION.title): Promise<string> {
  const created = await send(app, 'POST', '/listings', { ...DESCRIPTION, title }, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

async function quoteOf(app: Application, guest: Account, listingId: string, offset: number): Promise<string> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(offset), checkOut: daysFromToday(offset + 3), guests: 2 },
    guest.token,
  );
  expect(quote.status).toBe(201);
  return ((await quote.json()) as { id: string }).id;
}

/** Books a three-night stay of the listing (instant booking), answering the booking's id. */
async function bookingOf(app: Application, guest: Account, listingId: string, offset: number): Promise<string> {
  const quoteId = await quoteOf(app, guest, listingId, offset);
  const response = await send(app, 'POST', '/bookings', { quoteId }, guest.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function exportOf(app: Application, token: string): Promise<Exported> {
  const response = await send(app, 'GET', '/accounts/me/export', undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Exported;
}

describe('the export of a traveller', () => {
  it('is refused to a request that is not signed in', async () => {
    const app = await start();
    const response = await send(app, 'GET', '/accounts/me/export');
    expect(response.status).toBe(401);
  });

  it('gives the account without its password', async () => {
    const app = await start();
    const guest = await account(app, 'traveller@example.com', ['traveller', 'host']);

    const exported = await exportOf(app, guest.token);

    expect(exported.account).toEqual({ id: guest.id, email: 'traveller@example.com', roles: ['traveller', 'host'] });
    expect(JSON.stringify(exported)).not.toContain('password');
    expect(JSON.stringify(exported)).not.toContain(PASSWORD);
  });

  it('is empty of everything for an account that has done nothing', async () => {
    const app = await start();
    const guest = await account(app, 'traveller@example.com', ['traveller']);

    expect(await exportOf(app, guest.token)).toEqual({
      account: { id: guest.id, email: 'traveller@example.com', roles: ['traveller'] },
      bookings: [],
      quotes: [],
      holds: [],
      favourites: [],
      receipts: [],
    });
  });

  it('gives its own bookings with their history, their conditions and their payment, as the traveller reads them', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const bookingId = await bookingOf(app, guest, listingId, 10);

    const { bookings } = await exportOf(app, guest.token);

    expect(bookings).toHaveLength(1);
    const [booking] = bookings;
    expect(booking.id).toBe(bookingId);
    expect(booking.listingId).toBe(listingId);
    expect(booking.status).toBe('confirmed');
    expect(booking.lines.length).toBeGreaterThan(0);
    expect(booking.payment).toMatchObject({ status: 'due', amount: booking.total });
    expect(booking.history.map(entry => entry.status)).toEqual(['confirmed']);
    expect(booking.conditions).toHaveLength(1);
    expect(booking.conditions[0]).toMatchObject({ version: 1, by: guest.id });
    expect(booking.contact).toBeUndefined();
  });

  it('gives its own quotes in full, and its own holds that are still active', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const quoteId = await quoteOf(app, guest, listingId, 10);
    const held = await send(
      app,
      'POST',
      '/holds',
      { listingId, checkIn: daysFromToday(20), checkOut: daysFromToday(22), guests: 2 },
      guest.token,
    );
    expect(held.status).toBe(201);
    const holdId = ((await held.json()) as { id: string }).id;

    const exported = await exportOf(app, guest.token);

    expect(exported.quotes).toHaveLength(1);
    expect(exported.quotes[0]).toMatchObject({ id: quoteId, listingId });
    expect(exported.quotes[0].lines.length).toBeGreaterThan(0);
    expect(exported.quotes[0].houseRules).toBeDefined();
    expect(exported.holds).toEqual([expect.objectContaining({ id: holdId, listingId })]);
  });

  it('gives its own favourites', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    expect((await send(app, 'POST', `/listings/${listingId}/favourite`, undefined, guest.token)).status).toBe(200);

    const exported = await exportOf(app, guest.token);

    expect(exported.favourites).toEqual([expect.objectContaining({ id: listingId, title: DESCRIPTION.title })]);
  });

  it('gives the receipts of its own bookings', async () => {
    const provider = await providerAt();
    const app = await start({
      paymentProviderUrl: provider.url,
      paymentProviderKey: KEY,
      paymentWebhookSecret: SECRET,
      paymentTtlSeconds: 3600,
    });
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const bookingId = await bookingOf(app, guest, listingId, 10);
    expect((await send(app, 'POST', `/bookings/${bookingId}/pay`, undefined, guest.token)).status).toBe(201);
    const payment = [...provider.payments.values()].find(candidate => candidate.reference === bookingId)!;
    const body = JSON.stringify({
      id: `evt_${Math.random().toString(36).slice(2)}`,
      type: 'payment.succeeded',
      created: nowSeconds(),
      data: { id: payment.id, status: 'succeeded', fee: 0 },
    });
    const t = nowSeconds();
    const signature = createHmac('sha256', SECRET).update(`${t}.${body}`).digest('hex');
    const delivered = await fetch(`${app.address}/${app.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': `t=${t},v1=${signature}` },
      body,
    });
    expect(delivered.status).toBe(200);

    const exported = await exportOf(app, guest.token);

    expect(exported.receipts).toEqual([
      {
        number: 1,
        kind: 'payment',
        bookingId,
        amount: payment.amount,
        currency: 'EUR',
        at: expect.any(String),
        cardFee: 0,
      },
    ]);
    expect(exported.bookings[0].payment).toMatchObject({ status: 'paid' });
  });

  it('gives nothing of another traveller, nor the contact of a host the booking does not show', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'traveller@example.com', ['traveller']);
    const other = await account(app, 'other@example.com', ['traveller']);
    const listingId = await published(app, owner);
    const otherListingId = await published(app, owner, 'Seaside flat');
    const ownBooking = await bookingOf(app, guest, listingId, 10);
    await bookingOf(app, other, otherListingId, 30);
    const otherQuote = await quoteOf(app, other, otherListingId, 40);
    expect((await send(app, 'POST', `/listings/${otherListingId}/favourite`, undefined, other.token)).status).toBe(200);
    expect(
      (
        await send(
          app,
          'POST',
          '/holds',
          { listingId: otherListingId, checkIn: daysFromToday(50), checkOut: daysFromToday(52), guests: 2 },
          other.token,
        )
      ).status,
    ).toBe(201);

    const exported = await exportOf(app, guest.token);
    const text = JSON.stringify(exported);

    expect(exported.bookings.map(booking => booking.id)).toEqual([ownBooking]);
    expect(exported.quotes.map(quote => quote.id)).not.toContain(otherQuote);
    expect(exported.holds).toEqual([]);
    expect(exported.favourites).toEqual([]);
    expect(text).not.toContain('other@example.com');
    expect(text).not.toContain('host@example.com');
  });
});
