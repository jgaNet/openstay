import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
  body: any;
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

/** Sends a request to `on`, the server it is addressed to, and reads its JSON answer. */
async function call(
  on: Application,
  method: string,
  path: string,
  body?: unknown,
  token?: string,
  headers: Record<string, string> = {},
): Promise<Reply> {
  const sent: Record<string, string> = { ...headers };
  if (body !== undefined) {
    sent['content-type'] = 'application/json';
  }
  if (token !== undefined) {
    sent.authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${on.address}/${on.apiPrefix}${path}`, {
    method,
    headers: sent,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

/** Signs an account up on `on` and returns its id and a token. */
async function signInAt(on: Application, email: string, roles: string[]): Promise<Signed> {
  await call(on, 'POST', '/accounts', { email, password: PASSWORD, roles });
  const login = await call(on, 'POST', '/accounts/login', { email, password: PASSWORD });
  const me = await call(on, 'GET', '/accounts/me', undefined, login.body.token);
  return { id: me.body.id, token: login.body.token };
}

describe('bookings', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;
  let otherTraveller: Signed;

  async function start(options: { quoteTtlSeconds?: number; databasePath?: string } = {}): Promise<Application> {
    const started = await createApplication({ databasePath: ':memory:', ...options });
    await started.start(0);
    return started;
  }

  const send = (method: string, path: string, body?: unknown, token?: string, headers?: Record<string, string>) =>
    call(app, method, path, body, token, headers);

  const signIn = (email: string, roles: string[]) => signInAt(app, email, roles);

  /** A published listing of the host's, with a tourist tax of `touristTax` cents per guest and night. */
  async function publishedListing(touristTax = 300, signed: Signed = host): Promise<string> {
    const id = (await send('POST', '/listings', description, signed.token)).body.id;
    await send('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: touristTax }, signed.token);
    await send('POST', `/listings/${id}/publish`, undefined, signed.token);
    return id;
  }

  const ask = (listingId: string, checkIn: string, checkOut: string, guests = 1, signed: Signed = traveller) =>
    send('POST', '/quotes', { listingId, checkIn, checkOut, guests }, signed.token);

  /** A quote of the traveller's for a stay of `nights` nights, from `daysAhead` days from today. */
  async function quoteFor(listingId: string, nights = 3, daysAhead = 10, signed: Signed = traveller): Promise<string> {
    const reply = await ask(listingId, dayFromToday(daysAhead), dayFromToday(daysAhead + nights), 2, signed);
    expect(reply.status).toBe(201);
    return reply.body.id;
  }

  const book = (quoteId: string, signed: Signed = traveller, key?: string) =>
    send('POST', '/bookings', { quoteId }, signed.token, key === undefined ? undefined : { 'idempotency-key': key });

  beforeEach(async () => {
    app = await start();
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    otherTraveller = await signIn('someone@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  describe('booking from a quote', () => {
    it('confirms the stay at once and answers the id of the booking', async () => {
      const listingId = await publishedListing(300);
      const quoteId = await quoteFor(listingId, 3);
      const booked = await book(quoteId);
      expect(booked.status).toBe(201);
      expect(booked.body).toEqual({ id: expect.any(String) });
    });

    it('reads back every field of the booking, as the quote showed it, with the status confirmed', async () => {
      const listingId = await publishedListing(300);
      const quoteId = await quoteFor(listingId, 3);
      const quote = (await send('GET', `/quotes/${quoteId}`, undefined, traveller.token)).body;
      const { id } = (await book(quoteId)).body;

      const read = await send('GET', `/bookings/${id}`, undefined, traveller.token);
      expect(read.status).toBe(200);
      expect(read.body).toEqual({
        id,
        listingId,
        travellerId: traveller.id,
        hostId: host.id,
        checkIn: quote.checkIn,
        checkOut: quote.checkOut,
        guests: 2,
        lines: quote.lines,
        total: quote.total,
        cancellationPolicy: 'moderate',
        houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
        status: 'confirmed',
        payment: {
          status: 'due',
          amount: quote.total,
          fee: 0,
          verified: false,
          disputed: false,
          refunded: 0,
          dueBy: expect.any(String),
        },
        contact: { email: 'host@example.com' },
      });
    });

    it('keeps what the quote showed, whatever the listing says afterwards', async () => {
      const listingId = await publishedListing(300);
      const quoteId = await quoteFor(listingId, 3);
      const quote = (await send('GET', `/quotes/${quoteId}`, undefined, traveller.token)).body;
      const { id } = (await book(quoteId)).body;

      await send(
        'PUT',
        `/listings/${listingId}`,
        { ...description, nightlyPrice: 99999, cleaningFee: 1, cancellationPolicy: 'strict' },
        host.token,
      );
      await send('PUT', `/listings/${listingId}/tourist-tax`, { perGuestPerNight: 9999 }, host.token);

      const read = (await send('GET', `/bookings/${id}`, undefined, traveller.token)).body;
      expect(read.lines).toEqual(quote.lines);
      expect(read.total).toBe(quote.total);
      expect(read.cancellationPolicy).toBe('moderate');
    });

    it('refuses a quote that is someone else’s with 404, and a request that is not signed in with 401', async () => {
      const listingId = await publishedListing();
      const quoteId = await quoteFor(listingId);
      expect((await book(quoteId, otherTraveller)).status).toBe(404);
      expect((await book(quoteId, host)).status).toBe(404);
      expect((await send('POST', '/bookings', { quoteId })).status).toBe(401);
      expect((await send('POST', '/bookings', { quoteId }, 'made-up-token')).status).toBe(401);
      expect((await book(quoteId)).status).toBe(201);
    });

    it('refuses a quote that does not exist with 404', async () => {
      expect((await book('no-such-quote')).status).toBe(404);
    });

    it('refuses a body that is not right with 400', async () => {
      expect((await send('POST', '/bookings', undefined, traveller.token)).status).toBe(400);
      expect((await send('POST', '/bookings', ['not', 'an', 'object'], traveller.token)).status).toBe(400);
      expect((await send('POST', '/bookings', { quoteId: 7 }, traveller.token)).status).toBe(400);
      expect((await send('POST', '/bookings', {}, traveller.token)).status).toBe(400);
    });

    it('refuses a quote that is no longer valid with 409', async () => {
      await app.stop();
      app = await start({ quoteTtlSeconds: 1 });
      host = await signIn('host@example.com', ['host']);
      traveller = await signIn('traveller@example.com', ['traveller']);

      const listingId = await publishedListing();
      const quoteId = await quoteFor(listingId);
      await new Promise(resolve => setTimeout(resolve, 1100));
      const refused = await book(quoteId);
      expect(refused.status).toBe(409);
      expect(refused.body).toEqual({ error: 'the quote is no longer valid' });
    });

    it('refuses a quote whose listing is no longer published with 409, when it is suspended or archived', async () => {
      const suspended = await publishedListing();
      const suspendedQuote = await quoteFor(suspended);
      await send('POST', `/listings/${suspended}/suspend`, undefined, host.token);
      expect((await book(suspendedQuote)).status).toBe(409);

      const archived = await publishedListing();
      const archivedQuote = await quoteFor(archived);
      await send('POST', `/listings/${archived}/archive`, undefined, host.token);
      expect((await book(archivedQuote)).status).toBe(409);
    });

    it('refuses a quote when one of its nights was booked since, and the first booking stands', async () => {
      const listingId = await publishedListing();
      const mine = await quoteFor(listingId, 3, 10, traveller);
      const theirs = await quoteFor(listingId, 3, 12, otherTraveller);
      const first = await book(theirs, otherTraveller);
      expect(first.status).toBe(201);

      const refused = await book(mine);
      expect(refused.status).toBe(409);
      expect(refused.body).toEqual({ error: 'one of the nights cannot be booked' });
      expect((await send('GET', `/bookings/${first.body.id}`, undefined, otherTraveller.token)).status).toBe(200);
    });

    it('refuses a quote when one of its nights was blocked by the host since, with 409', async () => {
      const listingId = await publishedListing();
      const quoteId = await quoteFor(listingId, 3, 10);
      await send('POST', `/listings/${listingId}/block`, { from: dayFromToday(11), to: dayFromToday(12) }, host.token);
      expect((await book(quoteId)).status).toBe(409);
    });

    it('never confirms the same night twice, when many travellers book it at the same moment', async () => {
      const listingId = await publishedListing();
      const travellers = await Promise.all(
        Array.from({ length: 6 }, (_, index) => signIn(`crowd${index}@example.com`, ['traveller'])),
      );
      const quotes = await Promise.all(travellers.map(signed => quoteFor(listingId, 2, 10, signed)));

      const replies = await Promise.all(quotes.map((quoteId, index) => book(quoteId, travellers[index])));
      const statuses = replies.map(reply => reply.status).sort();
      expect(statuses).toEqual([201, 409, 409, 409, 409, 409]);
    });

    it('confirms exactly one of the bookings when two servers share the database and book at the same moment', async () => {
      const directory = mkdtempSync(join(tmpdir(), 'openstay-bookings-'));
      const databasePath = join(directory, 'openstay.db');
      const first = await createApplication({ databasePath });
      const second = await createApplication({ databasePath });
      try {
        await first.start(0);
        await second.start(0);
        const hostOnFirst = await signInAt(first, 'shared-host@example.com', ['host']);
        const alice = await signInAt(first, 'alice@example.com', ['traveller']);
        const bob = await signInAt(first, 'bob@example.com', ['traveller']);
        const listingId = (await call(first, 'POST', '/listings', description, hostOnFirst.token)).body.id;
        await call(first, 'POST', `/listings/${listingId}/publish`, undefined, hostOnFirst.token);
        const stay = { listingId, checkIn: dayFromToday(10), checkOut: dayFromToday(12), guests: 1 };
        const aliceQuote = (await call(first, 'POST', '/quotes', stay, alice.token)).body.id;
        const bobQuote = (await call(first, 'POST', '/quotes', stay, bob.token)).body.id;

        const [onFirst, onSecond] = await Promise.all([
          call(first, 'POST', '/bookings', { quoteId: aliceQuote }, alice.token),
          call(second, 'POST', '/bookings', { quoteId: bobQuote }, bob.token),
        ]);
        expect([onFirst.status, onSecond.status].sort()).toEqual([201, 409]);
      } finally {
        await first.stop();
        await second.stop();
        rmSync(directory, { recursive: true, force: true });
      }
    });
  });

  describe('the idempotency key', () => {
    it('answers the booking of the same key, and makes no new one, even when the quote is now taken', async () => {
      const listingId = await publishedListing();
      const quoteId = await quoteFor(listingId);
      const { id } = (await book(quoteId, traveller, 'trip-1')).body;

      const again = await book(quoteId, traveller, 'trip-1');
      expect(again.status).toBe(201);
      expect(again.body).toEqual({ id });
      expect((await send('GET', `/listings/${listingId}/bookings`, undefined, host.token)).body).toHaveLength(1);
    });

    it('answers the same booking after the quote has run out, since the booking was made in time', async () => {
      await app.stop();
      app = await start({ quoteTtlSeconds: 1 });
      host = await signIn('host@example.com', ['host']);
      traveller = await signIn('traveller@example.com', ['traveller']);

      const listingId = await publishedListing();
      const quoteId = await quoteFor(listingId);
      const { id } = (await book(quoteId, traveller, 'slow-network')).body;
      await new Promise(resolve => setTimeout(resolve, 1100));

      expect(await book(quoteId, traveller, 'slow-network')).toEqual({ status: 201, body: { id } });
    });

    it('is the traveller’s own: the same key from another traveller makes a booking of their own', async () => {
      const listingId = await publishedListing();
      const mine = await quoteFor(listingId, 2, 10, traveller);
      const theirs = await quoteFor(listingId, 2, 20, otherTraveller);
      const first = (await book(mine, traveller, 'same-key')).body.id;
      const second = await book(theirs, otherTraveller, 'same-key');
      expect(second.status).toBe(201);
      expect(second.body.id).not.toBe(first);
    });

    it('makes a booking for each request without a key, so the same quote is refused the second time', async () => {
      const listingId = await publishedListing();
      const quoteId = await quoteFor(listingId);
      expect((await book(quoteId)).status).toBe(201);
      expect((await book(quoteId)).status).toBe(409);
    });

    it('answers the booking of one key with its id when two requests with it arrive together', async () => {
      const listingId = await publishedListing();
      const quoteId = await quoteFor(listingId);
      const replies = await Promise.all([book(quoteId, traveller, 'once'), book(quoteId, traveller, 'once')]);
      expect(replies.map(reply => reply.status)).toEqual([201, 201]);
      expect(replies[0].body).toEqual(replies[1].body);
      expect((await send('GET', `/listings/${listingId}/bookings`, undefined, host.token)).body).toHaveLength(1);
    });

    it('refuses a key that is blank, or longer than 255 characters, with 422', async () => {
      const listingId = await publishedListing();
      const quoteId = await quoteFor(listingId);
      expect((await book(quoteId, traveller, '   ')).status).toBe(422);
      expect((await book(quoteId, traveller, 'k'.repeat(256))).status).toBe(422);
      expect((await book(quoteId, traveller, 'k'.repeat(255))).status).toBe(201);
    });
  });

  describe('booked nights', () => {
    it('shows them unavailable in the calendar, and the other nights available', async () => {
      const listingId = await publishedListing();
      await book(await quoteFor(listingId, 2, 10));
      const calendar = await send(
        'GET',
        `/listings/${listingId}/calendar?from=${dayFromToday(9)}&to=${dayFromToday(13)}`,
        undefined,
        traveller.token,
      );
      expect(calendar.body).toEqual([
        { date: dayFromToday(9), available: true },
        { date: dayFromToday(10), available: false },
        { date: dayFromToday(11), available: false },
        { date: dayFromToday(12), available: true },
      ]);
    });

    it('is not found by a search for any of them, and is found by a stay that avoids them', async () => {
      const listingId = await publishedListing();
      await book(await quoteFor(listingId, 2, 10));
      const search = (checkIn: number, checkOut: number) =>
        send(
          'GET',
          `/listings?city=Lisbon&checkIn=${dayFromToday(checkIn)}&checkOut=${dayFromToday(checkOut)}&guests=1`,
        );

      expect((await search(10, 11)).body.map((listing: { id: string }) => listing.id)).toEqual([]);
      expect((await search(11, 12)).body.map((listing: { id: string }) => listing.id)).toEqual([]);
      expect((await search(12, 14)).body.map((listing: { id: string }) => listing.id)).toEqual([listingId]);
    });

    it('gives no quote for them', async () => {
      const listingId = await publishedListing();
      await book(await quoteFor(listingId, 2, 10));
      expect((await ask(listingId, dayFromToday(11), dayFromToday(13))).status).toBe(409);
      expect((await ask(listingId, dayFromToday(12), dayFromToday(14))).status).toBe(201);
    });

    it('cannot be blocked by the host: a block that covers one is refused, and blocks none of its nights', async () => {
      const listingId = await publishedListing();
      await book(await quoteFor(listingId, 1, 10));
      const refused = await send(
        'POST',
        `/listings/${listingId}/block`,
        { from: dayFromToday(9), to: dayFromToday(12) },
        host.token,
      );
      expect(refused.status).toBe(409);
      expect(refused.body).toEqual({ error: 'a booked night cannot be blocked' });

      const calendar = await send(
        'GET',
        `/listings/${listingId}/calendar?from=${dayFromToday(9)}&to=${dayFromToday(12)}`,
        undefined,
        host.token,
      );
      expect(calendar.body.map((day: { available: boolean }) => day.available)).toEqual([true, false, true]);
    });

    it('can be blocked by the host when no night of the range is booked', async () => {
      const listingId = await publishedListing();
      await book(await quoteFor(listingId, 1, 10));
      const blocked = await send(
        'POST',
        `/listings/${listingId}/block`,
        { from: dayFromToday(11), to: dayFromToday(13) },
        host.token,
      );
      expect(blocked.status).toBe(204);
    });

    it('stays booked when the host suspends the listing, and the nights are still refused to travellers', async () => {
      const listingId = await publishedListing();
      await book(await quoteFor(listingId, 1, 10));
      await send('POST', `/listings/${listingId}/suspend`, undefined, host.token);
      expect((await ask(listingId, dayFromToday(10), dayFromToday(11))).status).toBe(404);
      expect((await send('GET', `/listings/${listingId}/bookings`, undefined, host.token)).body).toHaveLength(1);
    });
  });

  describe('who sees a booking', () => {
    it('lets the traveller and the host of its listing read it, and nobody else', async () => {
      const listingId = await publishedListing();
      const { id } = (await book(await quoteFor(listingId))).body;

      expect((await send('GET', `/bookings/${id}`, undefined, traveller.token)).status).toBe(200);
      expect((await send('GET', `/bookings/${id}`, undefined, host.token)).status).toBe(200);
      expect((await send('GET', `/bookings/${id}`, undefined, otherTraveller.token)).status).toBe(404);
      expect((await send('GET', `/bookings/${id}`, undefined, otherHost.token)).status).toBe(404);
      expect((await send('GET', `/bookings/${id}`)).status).toBe(401);
    });

    it('answers 404 for a booking that does not exist', async () => {
      expect((await send('GET', '/bookings/no-such-booking', undefined, traveller.token)).status).toBe(404);
    });

    it('lists the traveller’s own bookings, the most recently made first', async () => {
      const listingId = await publishedListing();
      const older = (await book(await quoteFor(listingId, 1, 10))).body.id;
      const newer = (await book(await quoteFor(listingId, 1, 20))).body.id;
      await book(await quoteFor(listingId, 1, 30, otherTraveller), otherTraveller);

      const mine = await send('GET', '/bookings/mine', undefined, traveller.token);
      expect(mine.status).toBe(200);
      expect(mine.body.map((booking: { id: string }) => booking.id)).toEqual([newer, older]);
    });

    it('answers an empty list when the traveller has no bookings, and 401 when not signed in', async () => {
      expect((await send('GET', '/bookings/mine', undefined, traveller.token)).body).toEqual([]);
      expect((await send('GET', '/bookings/mine')).status).toBe(401);
    });

    it('lets the host list a listing’s bookings, the most recently made first, and nobody else', async () => {
      const listingId = await publishedListing();
      const older = (await book(await quoteFor(listingId, 1, 10))).body.id;
      const newer = (await book(await quoteFor(listingId, 1, 20, otherTraveller), otherTraveller)).body.id;

      const listed = await send('GET', `/listings/${listingId}/bookings`, undefined, host.token);
      expect(listed.status).toBe(200);
      expect(listed.body.map((booking: { id: string }) => booking.id)).toEqual([newer, older]);
      expect((await send('GET', `/listings/${listingId}/bookings`, undefined, traveller.token)).status).toBe(403);
      expect((await send('GET', `/listings/${listingId}/bookings`, undefined, otherHost.token)).status).toBe(403);
      expect((await send('GET', `/listings/${listingId}/bookings`)).status).toBe(401);
      expect((await send('GET', '/listings/no-such-listing/bookings', undefined, host.token)).status).toBe(404);
    });
  });
});
