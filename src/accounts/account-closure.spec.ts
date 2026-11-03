import { Client } from 'pg';
import { testDatabaseUrl } from '../testing/test-database';
import { Application, createApplication } from '../app';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
type Body = any;
interface Reply {
  status: number;
  body: Body;
}
interface Signed {
  id: string;
  token: string;
}

const PASSWORD = 'correct horse';
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** `YYYY-MM-DD` for the day `days` after today, in UTC. */
function dayFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Waits past a request's time when it lasts one second. */
const pastOneSecond = () => new Promise(resolve => setTimeout(resolve, 1100));

/** Sends a request to `on`, the server it is addressed to, and reads its JSON answer, if it has one. */
async function call(on: Application, method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (token !== undefined) {
    headers.authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${on.address}/${on.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

describe('closing an account', () => {
  let databaseUrl: string;
  let app: Application;
  let host: Signed;
  let traveller: Signed;
  let otherTraveller: Signed;
  let member: Signed;

  async function start(options: { bookingRequestTtlSeconds?: number } = {}): Promise<Application> {
    const started = await createApplication({ databaseUrl, ...options });
    await started.start(0);
    return started;
  }

  const send = (method: string, path: string, body?: unknown, token?: string) => call(app, method, path, body, token);

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  /** A published listing of the host's, in `mode`. */
  async function listing(mode: 'instant' | 'request'): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 300 }, host.token);
    await send('PUT', `/listings/${id}/booking-mode`, { mode }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  /** A booking of the traveller's for three nights, `daysAhead` days from today. */
  async function bookingOn(listingId: string, daysAhead = 10, by: Signed = traveller): Promise<string> {
    const quote = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(daysAhead), checkOut: dayFromToday(daysAhead + 3), guests: 1 },
      by.token,
    );
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, by.token);
    expect(booked.status).toBe(201);
    return booked.body.id;
  }

  const close = (token: string) => send('POST', '/accounts/me/close', undefined, token);
  const logIn = (email: string) => send('POST', '/accounts/login', { email, password: PASSWORD });

  /** The rows of a query on the database the application keeps its state in. */
  async function rowsOf(sql: string, params: unknown[] = []): Promise<Body[]> {
    const client = new Client({ connectionString: databaseUrl });
    await client.connect();
    try {
      return (await client.query(sql, params)).rows;
    } finally {
      await client.end();
    }
  }

  beforeEach(async () => {
    databaseUrl = await testDatabaseUrl();
    app = await start();
    host = await signIn('host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    otherTraveller = await signIn('someone@example.com', ['traveller']);
    member = await signIn('member@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  describe('being allowed', () => {
    it('closes the account, which answers no content', async () => {
      expect((await close(traveller.token)).status).toBe(204);
    });

    it('stops the account signing in, with its own password, and its token working', async () => {
      expect((await close(traveller.token)).status).toBe(204);
      const login = await logIn('traveller@example.com');
      expect(login.status).toBe(401);
      expect(login.body).toEqual({ error: 'the email or the password is wrong' });
      expect((await send('GET', '/accounts/me', undefined, traveller.token)).status).toBe(401);
    });

    it('frees its email for a new account, which signs up and signs in with it', async () => {
      expect((await close(traveller.token)).status).toBe(204);
      const signedUp = await send('POST', '/accounts', {
        email: 'traveller@example.com',
        password: PASSWORD,
        roles: ['traveller'],
      });
      expect(signedUp.status).toBe(201);
      expect(signedUp.body.id).not.toBe(traveller.id);
      const login = await logIn('traveller@example.com');
      expect(login.status).toBe(200);
      expect((await send('GET', '/accounts/me', undefined, login.body.token)).body.id).toBe(signedUp.body.id);
    });

    it('is refused a second time, since the closed account’s token no longer works', async () => {
      expect((await close(traveller.token)).status).toBe(204);
      expect((await close(traveller.token)).status).toBe(401);
    });

    it('is not closed by a request without the account’s own token', async () => {
      expect((await send('POST', '/accounts/me/close')).status).toBe(401);
      expect((await send('POST', '/accounts/me/close', undefined, 'not-a-token')).status).toBe(401);
      expect((await logIn('traveller@example.com')).status).toBe(200);
    });

    it('is allowed once the only stay is cancelled by the traveller', async () => {
      const id = await bookingOn(await listing('instant'));
      expect((await send('POST', `/bookings/${id}/cancel`, undefined, traveller.token)).status).toBe(200);
      expect((await close(traveller.token)).status).toBe(204);
    });

    it('is allowed once the only request is declined by the host', async () => {
      const id = await bookingOn(await listing('request'));
      expect((await send('POST', `/bookings/${id}/decline`, undefined, host.token)).status).toBe(200);
      expect((await close(traveller.token)).status).toBe(204);
    });

    it('is allowed once a request nobody answered has expired', async () => {
      await app.stop();
      app = await start({ bookingRequestTtlSeconds: 1 });
      await bookingOn(await listing('request'));
      // Nothing reads the request first, so it still says requested when the close checks it: its time has passed.
      await pastOneSecond();
      expect((await close(traveller.token)).status).toBe(204);
    });
  });

  describe('being refused', () => {
    it('is refused while the traveller has a confirmed stay to come, and changes nothing', async () => {
      await bookingOn(await listing('instant'));
      const refused = await close(traveller.token);
      expect(refused.status).toBe(409);
      expect(refused.body).toEqual({ error: 'the account has a stay to come, so it cannot be closed' });
      expect((await logIn('traveller@example.com')).status).toBe(200);
      expect((await send('GET', '/accounts/me', undefined, traveller.token)).status).toBe(200);
    });

    it('is refused while the traveller has a request waiting for its host', async () => {
      await bookingOn(await listing('request'));
      expect((await close(traveller.token)).status).toBe(409);
    });

    it('is refused while the host has a stay to come on a listing they host', async () => {
      await bookingOn(await listing('instant'));
      const refused = await close(host.token);
      expect(refused.status).toBe(409);
      expect((await logIn('host@example.com')).status).toBe(200);
    });

    it('is refused while the host has a request waiting on a listing they host', async () => {
      await bookingOn(await listing('request'));
      expect((await close(host.token)).status).toBe(409);
    });

    it('is not refused by a stay of someone else', async () => {
      await bookingOn(await listing('instant'), 10, otherTraveller);
      expect((await close(traveller.token)).status).toBe(204);
    });
  });

  describe('what goes', () => {
    it('takes the holds of the account, so their nights are free for others', async () => {
      const listingId = await listing('instant');
      const stay = { checkIn: dayFromToday(10), checkOut: dayFromToday(13) };
      const quoteFor = (token: string) => send('POST', '/quotes', { listingId, ...stay, guests: 1 }, token);
      expect((await send('POST', '/holds', { listingId, ...stay, guests: 1 }, traveller.token)).status).toBe(201);
      const heldBefore = await quoteFor(otherTraveller.token);
      expect(heldBefore.status).not.toBe(201);

      expect((await close(traveller.token)).status).toBe(204);
      expect((await quoteFor(otherTraveller.token)).status).toBe(201);
    });

    it('takes the favourites of the account', async () => {
      const listingId = await listing('instant');
      expect((await send('POST', `/listings/${listingId}/favourite`, undefined, traveller.token)).status).toBe(204);
      expect(await rowsOf('SELECT 1 FROM favourites WHERE account_id = $1', [traveller.id])).toHaveLength(1);

      expect((await close(traveller.token)).status).toBe(204);
      expect(await rowsOf('SELECT 1 FROM favourites WHERE account_id = $1', [traveller.id])).toHaveLength(0);
    });

    it('takes the account out of the organisations it was a member of', async () => {
      const organisation = (await send('POST', '/organisations', { name: 'Coastal Stays' }, host.token)).body.id;
      expect(
        (
          await send(
            'POST',
            `/organisations/${organisation}/members`,
            { email: 'member@example.com', role: 'viewer' },
            host.token,
          )
        ).status,
      ).toBe(201);
      expect((await send('GET', `/organisations/${organisation}`, undefined, host.token)).body.members).toHaveLength(1);

      expect((await close(member.token)).status).toBe(204);
      const members = (await send('GET', `/organisations/${organisation}`, undefined, host.token)).body.members;
      expect(members).toEqual([]);
    });

    it('archives the listings of the host, which no search finds any more', async () => {
      const listingId = await listing('instant');
      expect((await send('GET', '/listings?city=Lisbon')).body.map((found: Body) => found.id)).toContain(listingId);

      expect((await close(host.token)).status).toBe(204);
      expect(await rowsOf('SELECT status FROM listings WHERE id = $1', [listingId])).toEqual([{ status: 'archived' }]);
      expect((await send('GET', `/listings/${listingId}`)).status).toBe(404);
      expect((await send('GET', '/listings?city=Lisbon')).body.map((found: Body) => found.id)).not.toContain(listingId);
    });

    it('keeps the bookings of the account, which are the record of its money', async () => {
      const id = await bookingOn(await listing('instant'));
      expect((await send('POST', `/bookings/${id}/cancel`, undefined, traveller.token)).status).toBe(200);
      expect((await close(traveller.token)).status).toBe(204);
      expect(await rowsOf('SELECT id FROM bookings WHERE id = $1', [id])).toHaveLength(1);
      expect((await send('GET', `/bookings/${id}`, undefined, host.token)).body.status).toBe('cancelled');
    });
  });

  describe('what stays', () => {
    it('keeps the bookings of a closed traveller for the host, with no contact for them', async () => {
      const id = await bookingOn(await listing('instant'));
      expect((await send('GET', `/bookings/${id}`, undefined, host.token)).body.contact).toEqual({
        email: 'traveller@example.com',
      });
      expect((await send('POST', `/bookings/${id}/cancel`, undefined, traveller.token)).status).toBe(200);

      expect((await close(traveller.token)).status).toBe(204);
      const read = await send('GET', `/bookings/${id}`, undefined, host.token);
      expect(read.status).toBe(200);
      expect(read.body).toMatchObject({ id, status: 'cancelled' });
      expect(read.body).not.toHaveProperty('contact');
      expect(await rowsOf('SELECT id FROM bookings WHERE id = $1', [id])).toHaveLength(1);
    });

    it('shows the traveller the host’s contact on a cancelled stay while the host is open', async () => {
      const id = await bookingOn(await listing('instant'));
      expect((await send('POST', `/bookings/${id}/cancel`, undefined, traveller.token)).status).toBe(200);
      expect((await send('GET', `/bookings/${id}`, undefined, traveller.token)).body.contact).toEqual({
        email: 'host@example.com',
      });
    });

    it('shows the traveller of a cancelled stay no contact once the host is closed', async () => {
      const listingId = await listing('instant');
      const id = await bookingOn(listingId);
      expect((await send('POST', `/bookings/${id}/cancel`, undefined, traveller.token)).status).toBe(200);
      expect((await close(host.token)).status).toBe(204);
      const read = await send('GET', `/bookings/${id}`, undefined, traveller.token);
      expect(read.body).toMatchObject({ status: 'cancelled' });
      expect(read.body).not.toHaveProperty('contact');
    });
  });
});
