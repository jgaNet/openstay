import { randomUUID } from 'node:crypto';
import { Application, createApplication } from '../app';
import { newTestDatabase, TestDatabase, withConnection } from '../test-database';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

interface Account {
  id: string;
  email: string;
  password: string;
  token: string;
}

const PASSWORD = 'correct horse';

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

describe('closing an account', () => {
  let testDatabase: TestDatabase;
  let app: Application | undefined;

  beforeEach(async () => {
    testDatabase = await newTestDatabase();
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    await testDatabase.drop();
  });

  async function start(): Promise<Application> {
    app = await createApplication({ databaseUrl: testDatabase.url, notifyUrl: '' });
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

  async function accountWith(roles: string[]): Promise<Account> {
    const email = `account-${randomUUID()}@example.com`;
    const created = await request('POST', '/accounts', { body: { email, password: PASSWORD, roles } });
    expect(created.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: PASSWORD } });
    expect(signedIn.status).toBe(200);
    return { id: created.body.id as string, email, password: PASSWORD, token: signedIn.body.token as string };
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  const closeAs = (account: Account) => request('POST', '/accounts/me/close', { token: account.token });

  const signsIn = async (account: Account) =>
    request('POST', '/accounts/login', { body: { email: account.email, password: account.password } });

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

  /** Books a stay for `guest` and returns the booking's id. */
  async function bookingFor(guest: Account, listingId: string, startsIn: number): Promise<string> {
    const asked = await request('POST', '/quotes', { token: guest.token, body: stay(listingId, startsIn) });
    expect(asked.status).toBe(201);
    const booked = await request('POST', '/bookings', { token: guest.token, body: { quoteId: asked.body.id } });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  /** Moves a booking's dates, as the database holds them, so a stay can be over in a test. */
  async function setDates(bookingId: string, checkIn: string, checkOut: string): Promise<void> {
    await withConnection(testDatabase.url, database =>
      database.run('UPDATE bookings SET check_in = ?, check_out = ? WHERE id = ?', [checkIn, checkOut, bookingId]),
    );
  }

  async function rowOf(table: string, where: string, params: unknown[]): Promise<Record<string, unknown> | undefined> {
    return withConnection(testDatabase.url, database => database.get(`SELECT * FROM ${table} WHERE ${where}`, params));
  }

  describe('closing', () => {
    it('closes the account signed in, which then cannot sign in or use its token', async () => {
      await start();
      const account = await accountWith(['traveller']);

      const closed = await closeAs(account);
      expect(closed.status).toBe(200);
      expect(closed.body).toEqual({ id: account.id });

      // The email and the password are refused alike, as an unknown email is.
      const unknown = await request('POST', '/accounts/login', {
        body: { email: 'nobody@example.com', password: PASSWORD },
      });
      const closedSignIn = await signsIn(account);
      expect(closedSignIn.status).toBe(401);
      expect(closedSignIn.body).toEqual(unknown.body);

      // The token that was signed in before proves nothing any more.
      expect((await request('GET', '/accounts/me', { token: account.token })).status).toBe(401);
      expect((await closeAs(account)).status).toBe(401);
    });

    it('refuses a close with no sign-in, or with a token that proves nothing, as 401', async () => {
      await start();
      const account = await accountWith(['traveller']);

      expect((await request('POST', '/accounts/me/close')).status).toBe(401);
      expect((await request('POST', '/accounts/me/close', { token: 'not-a-token' })).status).toBe(401);
      // The account is still open.
      expect((await signsIn(account)).status).toBe(200);
    });

    it('keeps no email and no password in the database once closed', async () => {
      await start();
      const account = await accountWith(['traveller']);
      await closeAs(account);

      const row = await rowOf('accounts', 'id = ?', [account.id]);
      expect(row).toMatchObject({ email: null, password_hash: null });
      expect(typeof row!.closed_at).toBe('string');
    });

    it('frees its email, so a new account can be made with it and signs in on its own', async () => {
      await start();
      const account = await accountWith(['traveller']);
      await closeAs(account);

      const created = await request('POST', '/accounts', {
        body: { email: account.email, password: 'a new password', roles: ['host'] },
      });
      expect(created.status).toBe(201);
      expect(created.body.id).not.toBe(account.id);

      const signedIn = await request('POST', '/accounts/login', {
        body: { email: account.email, password: 'a new password' },
      });
      expect(signedIn.status).toBe(200);
      const me = await request('GET', '/accounts/me', { token: signedIn.body.token as string });
      expect(me.body).toEqual({ id: created.body.id, email: account.email, roles: ['host'] });
    });

    it('refuses a close while a traveller has a confirmed stay to come, with 409, and the account stays open', async () => {
      await start();
      const owner = await host();
      const listing = await listingIn(owner.token);
      const guest = await traveller();
      await bookingFor(guest, listing, 5);

      const closed = await closeAs(guest);
      expect(closed.status).toBe(409);
      expect((await signsIn(guest)).status).toBe(200);
    });

    it('refuses a close while a traveller has a requested stay to come', async () => {
      await start();
      const owner = await host();
      const listing = await listingIn(owner.token, 'request');
      const guest = await traveller();
      const bookingId = await bookingFor(guest, listing, 5);
      expect((await request('GET', `/bookings/${bookingId}`, { token: guest.token })).body.status).toBe('requested');

      expect((await closeAs(guest)).status).toBe(409);
    });

    it('refuses a close while a host has a confirmed stay to come on a listing it hosts', async () => {
      await start();
      const owner = await host();
      const listing = await listingIn(owner.token);
      await bookingFor(await traveller(), listing, 5);

      expect((await closeAs(owner)).status).toBe(409);
      expect((await signsIn(owner)).status).toBe(200);
    });

    it('refuses a close while a host has a requested stay to come on a listing it hosts', async () => {
      await start();
      const owner = await host();
      const listing = await listingIn(owner.token, 'request');
      await bookingFor(await traveller(), listing, 5);

      expect((await closeAs(owner)).status).toBe(409);
    });

    it('allows a close once the stay is over: a check-out today is no stay to come', async () => {
      await start();
      const owner = await host();
      const listing = await listingIn(owner.token);
      const guest = await traveller();
      const bookingId = await bookingFor(guest, listing, 5);
      await setDates(bookingId, daysFromToday(-2), daysFromToday(0));

      expect((await closeAs(guest)).status).toBe(200);
    });

    it('allows a close once a cancelled booking has been cancelled', async () => {
      await start();
      const owner = await host();
      const listing = await listingIn(owner.token);
      const guest = await traveller();
      const bookingId = await bookingFor(guest, listing, 5);
      expect((await request('POST', `/bookings/${bookingId}/cancel`, { token: guest.token })).status).toBe(200);

      expect((await closeAs(guest)).status).toBe(200);
    });

    it('allows a close when the request still waiting has run out of time', async () => {
      await start();
      const owner = await host();
      const listing = await listingIn(owner.token, 'request');
      const guest = await traveller();
      const bookingId = await bookingFor(guest, listing, 5);
      await withConnection(testDatabase.url, database =>
        database.run('UPDATE bookings SET expires_at = ? WHERE id = ?', ['2000-01-01T00:00:00.000Z', bookingId]),
      );

      expect((await closeAs(guest)).status).toBe(200);
    });

    it('changes nothing when it refuses a close: the listing stays published and the account signs in', async () => {
      await start();
      const owner = await host();
      const listing = await listingIn(owner.token);
      await bookingFor(await traveller(), listing, 5);

      expect((await closeAs(owner)).status).toBe(409);
      expect((await request('GET', `/listings/${listing}`)).body.status).toBe('published');
      expect((await signsIn(owner)).status).toBe(200);
    });
  });

  describe('what goes', () => {
    it('archives its listings, which no traveller can see or book, and leaves the listings of others alone', async () => {
      await start();
      const owner = await host();
      const listing = await listingIn(owner.token);
      const other = await host();
      const otherListing = await listingIn(other.token);

      expect((await closeAs(owner)).status).toBe(200);

      expect((await rowOf('listings', 'id = ?', [listing]))!.status).toBe('archived');
      expect((await request('GET', `/listings/${listing}`)).status).toBe(404);
      const guest = await traveller();
      const asked = await request('POST', '/quotes', { token: guest.token, body: stay(listing, 5) });
      expect(asked.status).not.toBe(201);

      expect((await request('GET', `/listings/${otherListing}`)).body.status).toBe('published');
    });

    it('removes its holds, so their nights are free for others, and its favourites', async () => {
      await start();
      const owner = await host();
      const listing = await listingIn(owner.token);
      const guest = await traveller();
      expect((await request('POST', `/listings/${listing}/favourite`, { token: guest.token })).status).toBe(200);
      expect((await request('POST', '/holds', { token: guest.token, body: stay(listing, 5) })).status).toBe(201);

      expect((await closeAs(guest)).status).toBe(200);

      expect(await rowOf('holds', 'account_id = ?', [guest.id])).toBeUndefined();
      expect(await rowOf('favourites', 'account_id = ?', [guest.id])).toBeUndefined();
      const others = await traveller();
      expect((await request('POST', '/holds', { token: others.token, body: stay(listing, 5) })).status).toBe(201);
    });

    it('removes its memberships of organisations, so its members are listed without it', async () => {
      await start();
      const owner = await host();
      const organisation = await request('POST', '/organisations', {
        token: owner.token,
        body: { name: 'Lisbon stays' },
      });
      expect(organisation.status).toBe(201);
      const member = await host();
      const added = await request('POST', `/organisations/${organisation.body.id}/members`, {
        token: owner.token,
        body: { email: member.email, role: 'manager' },
      });
      expect(added.status).toBe(201);

      expect((await closeAs(member)).status).toBe(200);

      const read = await request('GET', `/organisations/${organisation.body.id}`, { token: owner.token });
      expect(read.status).toBe(200);
      // The owner is not a member row of its own organisation, so the members left are none.
      expect(read.body.members).toEqual([]);
    });
  });

  describe('what stays', () => {
    it('keeps its bookings, which its host still reads, and the contact of a closed traveller is never shown', async () => {
      await start();
      const owner = await host();
      const listing = await listingIn(owner.token);
      const guest = await traveller();
      const bookingId = await bookingFor(guest, listing, 5);
      expect((await request('GET', `/bookings/${bookingId}`, { token: owner.token })).body.contact).toEqual({
        email: guest.email,
      });
      await setDates(bookingId, daysFromToday(-4), daysFromToday(-2));

      expect((await closeAs(guest)).status).toBe(200);

      const read = await request('GET', `/bookings/${bookingId}`, { token: owner.token });
      expect(read.status).toBe(200);
      expect(read.body.status).toBe('confirmed');
      expect(read.body.travellerId).toBe(guest.id);
      expect(read.body).not.toHaveProperty('contact');
      expect(JSON.stringify(read.body)).not.toContain(guest.email);
    });

    it('keeps the contact of a host who is closed out of its booking, as the traveller reads it', async () => {
      await start();
      const owner = await host();
      const listing = await listingIn(owner.token);
      const guest = await traveller();
      const bookingId = await bookingFor(guest, listing, 5);
      expect((await request('GET', `/bookings/${bookingId}`, { token: guest.token })).body.contact).toEqual({
        email: owner.email,
      });
      await setDates(bookingId, daysFromToday(-4), daysFromToday(-2));

      expect((await closeAs(owner)).status).toBe(200);

      const read = await request('GET', `/bookings/${bookingId}`, { token: guest.token });
      expect(read.status).toBe(200);
      expect(read.body.status).toBe('confirmed');
      expect(read.body).not.toHaveProperty('contact');
      expect(JSON.stringify(read.body)).not.toContain(owner.email);
    });

    it('keeps the booking itself in the database, with its traveller and host ids', async () => {
      await start();
      const owner = await host();
      const listing = await listingIn(owner.token);
      const guest = await traveller();
      const bookingId = await bookingFor(guest, listing, 5);
      await setDates(bookingId, daysFromToday(-4), daysFromToday(-2));

      expect((await closeAs(guest)).status).toBe(200);

      expect(
        await rowOf('bookings', 'id = ? AND traveller_id = ? AND host_id = ?', [bookingId, guest.id, owner.id]),
      ).toBeDefined();
    });
  });
});
