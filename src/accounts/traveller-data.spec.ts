import { randomUUID } from 'node:crypto';
import { Application, createApplication } from '../app';
import { newTestDatabase, TestDatabase, withConnection } from '../test-database';
import {
  event,
  nowSeconds,
  PASSWORD,
  PROVIDER_KEY,
  SECRET,
  signature,
  StandInProvider,
} from '../payments/test-helpers';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

interface Account {
  id: string;
  email: string;
  token: string;
}

const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'flexible',
};

const DAY_MS = 86_400_000;
const daysFromToday = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

describe("a traveller's data", () => {
  let testDatabase: TestDatabase;
  let provider: StandInProvider;
  let app: Application | undefined;

  beforeEach(async () => {
    testDatabase = await newTestDatabase();
    provider = new StandInProvider();
    await provider.listen();
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    await provider.close();
    await testDatabase.drop();
  });

  async function start(): Promise<Application> {
    app = await createApplication({
      databaseUrl: testDatabase.url,
      notifyUrl: '',
      paymentProviderUrl: provider.url,
      paymentProviderKey: PROVIDER_KEY,
      paymentWebhookSecret: SECRET,
    });
    await app.start(0);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token }: { body?: unknown; token?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  /** Sends a webhook body, signed the way the provider signs them. */
  async function deliver(body: string): Promise<Reply> {
    const response = await fetch(`${app!.address}/${app!.apiPrefix}/payments/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'provider-signature': signature(body) },
      body,
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  async function accountWith(roles: string[]): Promise<Account> {
    const email = `account-${randomUUID()}@example.com`;
    const created = await request('POST', '/accounts', { body: { email, password: PASSWORD, roles } });
    expect(created.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: PASSWORD } });
    return { id: created.body.id as string, email, token: signedIn.body.token as string };
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  /** Creates a listing for `token`, publishes it, sets its booking mode, and returns its id. */
  async function listingIn(token: string, mode: 'instant' | 'request' = 'instant'): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    expect((await request('PUT', `/listings/${id}/booking-mode`, { token, body: { mode } })).status).toBe(200);
    return id;
  }

  /** A stay of 2 nights starting `startsIn` days from today. */
  const stay = (listingId: string, startsIn: number) => ({
    listingId,
    checkIn: daysFromToday(startsIn),
    checkOut: daysFromToday(startsIn + 2),
    guests: 2,
  });

  async function quoteFor(guest: Account, listingId: string, startsIn: number): Promise<string> {
    const asked = await request('POST', '/quotes', { token: guest.token, body: stay(listingId, startsIn) });
    expect(asked.status).toBe(201);
    return asked.body.id as string;
  }

  async function bookingFor(guest: Account, listingId: string, startsIn: number): Promise<string> {
    const quoteId = await quoteFor(guest, listingId, startsIn);
    const booked = await request('POST', '/bookings', { token: guest.token, body: { quoteId } });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  /** A booking paid through the provider, whose payment the provider reports succeeded. */
  async function paidBookingFor(guest: Account, listingId: string, startsIn: number): Promise<string> {
    const id = await bookingFor(guest, listingId, startsIn);
    const paid = await request('POST', `/bookings/${id}/pay`, { token: guest.token });
    expect(paid.status).toBe(201);
    const { total } = (await request('GET', `/bookings/${id}`, { token: guest.token })).body as { total: number };
    const body = event(
      'payment.succeeded',
      { id: paid.body.paymentId, amount: total, reference: id, status: 'succeeded', fee: 1234 },
      nowSeconds(),
    );
    expect((await deliver(body)).status).toBe(200);
    return id;
  }

  async function exportOf(guest: Account): Promise<Reply> {
    return request('GET', '/accounts/me/export', { token: guest.token });
  }

  it('refuses a request with no token, or with a token that proves nothing', async () => {
    await start();
    expect((await request('GET', '/accounts/me/export')).status).toBe(401);
    expect((await request('GET', '/accounts/me/export', { token: 'not-a-token' })).status).toBe(401);
  });

  it('gives an empty export, with the account and nothing else, to an account that has made nothing', async () => {
    await start();
    const guest = await traveller();

    const reply = await exportOf(guest);

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      account: { id: guest.id, email: guest.email, roles: ['traveller'] },
      bookings: [],
      quotes: [],
      holds: [],
      favourites: [],
      receipts: [],
    });
  });

  it('gives the account without its password, or anything that signs in with it', async () => {
    await start();
    const guest = await traveller();

    const reply = await exportOf(guest);
    const storedHash = await withConnection(testDatabase.url, database =>
      database.get<{ password_hash: string }>('SELECT password_hash FROM accounts WHERE id = ?', [guest.id]),
    );

    expect(reply.status).toBe(200);
    expect(Object.keys(reply.body.account).sort()).toEqual(['email', 'id', 'roles']);
    const text = JSON.stringify(reply.body);
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain(storedHash!.password_hash);
  });

  it('gives each booking with its history and conditions, and the host’s contact only once it is confirmed', async () => {
    await start();
    const hostAccount = await host();
    const instant = await listingIn(hostAccount.token, 'instant');
    const onRequest = await listingIn(hostAccount.token, 'request');
    const guest = await traveller();
    const confirmedId = await bookingFor(guest, instant, 10);
    const requestedId = await bookingFor(guest, onRequest, 10);

    const { bookings } = (await exportOf(guest)).body as {
      bookings: { id: string; status: string; contact?: { email: string }; history: { status: string }[] }[];
    };
    const byId = new Map(bookings.map(booking => [booking.id, booking]));

    expect(bookings).toHaveLength(2);
    const confirmed = byId.get(confirmedId)!;
    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.contact).toEqual({ email: hostAccount.email });
    expect(confirmed.history.map(step => step.status)).toEqual(['confirmed']);
    const requested = byId.get(requestedId)!;
    expect(requested.status).toBe('requested');
    expect(requested).not.toHaveProperty('contact');
    expect(requested.history.map(step => step.status)).toEqual(['requested']);
  });

  it('gives the conditions a booking was under, as the booking’s own endpoint gives them', async () => {
    await start();
    const listing = await listingIn((await host()).token, 'instant');
    const guest = await traveller();
    const id = await bookingFor(guest, listing, 10);

    const { bookings } = (await exportOf(guest)).body as { bookings: { id: string; conditions: unknown }[] };
    const endpoint = await request('GET', `/bookings/${id}/conditions`, { token: guest.token });

    expect(endpoint.status).toBe(200);
    expect(bookings.find(booking => booking.id === id)!.conditions).toEqual(endpoint.body);
  });

  it('gives only the traveller’s own quotes, holds, favourites, bookings and receipts, in full', async () => {
    await start();
    const hostAccount = await host();
    const listing = await listingIn(hostAccount.token, 'instant');
    const other = await listingIn(hostAccount.token, 'instant');
    const guest = await traveller();
    const stranger = await traveller();

    const quoteId = await quoteFor(guest, listing, 10);
    const bookingId = await bookingFor(guest, listing, 20); // makes a quote of its own, as a stay does
    const quoteIdsOf = async (account: Account) =>
      ((await request('GET', '/quotes/mine', { token: account.token })).body as { id: string }[]).map(q => q.id).sort();
    const holdCreated = await request('POST', '/holds', { token: guest.token, body: stay(listing, 30) });
    expect(holdCreated.status).toBe(201);
    expect((await request('POST', `/listings/${other}/favourite`, { token: guest.token })).status).toBe(200);
    const paidId = await paidBookingFor(guest, other, 40);

    // The stranger's own quote, booking, hold, favourite and receipt, on the same listings, none of which may appear.
    const strangerQuote = await quoteFor(stranger, listing, 50);
    const strangerBooking = await bookingFor(stranger, listing, 60);
    await request('POST', '/holds', { token: stranger.token, body: stay(listing, 70) });
    await request('POST', `/listings/${listing}/favourite`, { token: stranger.token });
    await paidBookingFor(stranger, other, 80);

    const reply = await exportOf(guest);
    expect(reply.status).toBe(200);
    const data = reply.body as Record<string, unknown[]>;

    // The traveller's quotes are exactly those the quotes list gives them: the one asked for, and one made by each booking.
    const quotes = data.quotes as { id: string; listingId: string; guests: number }[];
    expect(quotes.map(quote => quote.id).sort()).toEqual(await quoteIdsOf(guest));
    expect(quotes.map(quote => quote.id)).toContain(quoteId);
    expect(quotes.map(quote => quote.id)).not.toContain(strangerQuote);
    expect(quotes.every(quote => quote.guests === 2)).toBe(true);
    expect(quotes[0]).toHaveProperty('lines');
    expect(quotes[0]).toHaveProperty('nightlyPrices');
    expect(data.holds).toEqual([expect.objectContaining({ id: holdCreated.body.id, listingId: listing })]);
    expect(data.favourites).toEqual([expect.objectContaining({ id: other, title: DESCRIPTION.title })]);

    const bookingIds = (data.bookings as { id: string }[]).map(booking => booking.id).sort();
    expect(bookingIds).toEqual([bookingId, paidId].sort());
    expect(bookingIds).not.toContain(strangerBooking);

    const receipts = data.receipts as { bookingId: string }[];
    expect(receipts).toHaveLength(1);
    expect(receipts[0].bookingId).toBe(paidId);
  });

  it('gives a stranger’s data to no one else: the other traveller sees only their own quotes and bookings', async () => {
    await start();
    const listing = await listingIn((await host()).token, 'instant');
    const guest = await traveller();
    const stranger = await traveller();
    await bookingFor(stranger, listing, 10);
    await quoteFor(stranger, listing, 20);

    const data = (await exportOf(guest)).body as Record<string, unknown[]>;

    expect(data.bookings).toEqual([]);
    expect(data.quotes).toEqual([]);
  });
});
