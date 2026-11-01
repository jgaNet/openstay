import { startTestApplication, temporaryDatabase, TestClient } from '../testing';

const description = {
  title: 'Flat by the canal',
  city: 'Amsterdam',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 3000,
  cancellationPolicy: 'moderate',
};

const DAY = 24 * 60 * 60 * 1000;
/** The date `days` from today, UTC. */
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

describe('bookings', () => {
  let client: TestClient;
  let host: string;
  let otherHost: string;
  let traveller: string;
  let otherTraveller: string;

  async function account(email: string, roles: string[]): Promise<string> {
    await client.request('POST', '/accounts', { email, password: 'secret-pass', roles });
    return (await client.request('POST', '/accounts/login', { email, password: 'secret-pass' })).body.token;
  }
  async function accountId(token: string): Promise<string> {
    return (await client.request('GET', '/accounts/me', undefined, token)).body.id;
  }

  async function start(databasePath?: string) {
    client = await startTestApplication(databasePath);
    host = await account('host@example.com', ['host']);
    otherHost = await account('other-host@example.com', ['host']);
    traveller = await account('traveller@example.com', ['traveller']);
    otherTraveller = await account('other@example.com', ['traveller']);
  }

  beforeEach(async () => {
    await start();
  });
  afterEach(async () => {
    await client.close();
  });

  async function listing(token = host): Promise<string> {
    const response = await client.request('POST', '/listings', description, token);
    expect(response.status).toBe(201);
    expect((await client.request('POST', `/listings/${response.body.id}/publish`, undefined, token)).status).toBe(204);
    return response.body.id;
  }
  async function quote(listingId: string, from = 10, nights = 3, token = traveller): Promise<string> {
    const body = { listingId, checkIn: inDays(from), checkOut: inDays(from + nights), guests: 2 };
    const response = await client.request('POST', '/quotes', body, token);
    expect(response.status).toBe(201);
    return response.body.id;
  }
  const book = (quoteId: unknown, token = traveller) => client.request('POST', '/bookings', { quoteId }, token);
  async function booked(quoteId: string, token = traveller): Promise<string> {
    const response = await book(quoteId, token);
    expect(response.status).toBe(201);
    return response.body.id;
  }
  const read = (id: string, token = traveller) => client.request('GET', `/bookings/${id}`, undefined, token);
  const mine = (token = traveller) => client.request('GET', '/bookings/mine', undefined, token);
  const ofListing = (id: string, token = host) => client.request('GET', `/listings/${id}/bookings`, undefined, token);

  describe('booking', () => {
    it('confirms the stay at once and keeps everything the quote showed', async () => {
      const id = await listing();
      await client.request('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 250 }, host);
      const quoteId = await quote(id);
      const shown = (await client.request('GET', `/quotes/${quoteId}`, undefined, traveller)).body;
      const created = await book(quoteId);
      expect(created.status).toBe(201);
      expect(Object.keys(created.body)).toEqual(['id']);
      expect(await read(created.body.id)).toEqual({
        status: 200,
        body: {
          id: created.body.id,
          listingId: id,
          travellerId: await accountId(traveller),
          hostId: await accountId(host),
          checkIn: inDays(10),
          checkOut: inDays(13),
          guests: 2,
          lines: shown.lines,
          total: 40500,
          cancellationPolicy: 'moderate',
          status: 'confirmed',
          contact: { email: 'host@example.com' },
        },
      });
    });

    it('stays as it was when the host changes the price, the fee, the tax or the policy', async () => {
      const id = await listing();
      const bookingId = await booked(await quote(id));
      const before = (await read(bookingId)).body;
      const changed = { ...description, nightlyPrice: 99000, cleaningFee: 7, cancellationPolicy: 'strict' };
      expect((await client.request('PUT', `/listings/${id}`, changed, host)).status).toBe(204);
      await client.request('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 900 }, host);
      expect((await read(bookingId)).body).toEqual(before);
    });

    it('keeps the price of the quote, not that of the listing at booking time', async () => {
      const id = await listing();
      const quoteId = await quote(id);
      const quoted = (await client.request('GET', `/quotes/${quoteId}`, undefined, traveller)).body;
      const changed = { ...description, nightlyPrice: 99000, cancellationPolicy: 'flexible' };
      await client.request('PUT', `/listings/${id}`, changed, host);
      const booking = (await read(await booked(quoteId))).body;
      expect(booking.lines).toEqual(quoted.lines);
      expect(booking.total).toBe(quoted.total);
      expect(booking.cancellationPolicy).toBe('moderate');
    });

    it('is kept in the database across a restart', async () => {
      const database = temporaryDatabase();
      await client.close();
      await start(database.path);
      const bookingId = await booked(await quote(await listing()));
      const before = (await read(bookingId)).body;
      await client.close();
      client = await startTestApplication(database.path);
      expect((await read(bookingId)).body).toEqual(before);
      await client.close();
      database.remove();
      await start();
    });

    it('refuses anyone not signed in with 401', async () => {
      const quoteId = await quote(await listing());
      expect((await book(quoteId, '')).status).toBe(401);
    });

    it('refuses a request that makes no sense with 400', async () => {
      expect((await client.request('POST', '/bookings', undefined, traveller)).status).toBe(400);
      expect((await book(undefined)).status).toBe(400);
      expect((await book(12)).status).toBe(400);
    });

    it('refuses someone else’s quote, or none, with 404', async () => {
      const id = await listing();
      const quoteId = await quote(id);
      expect((await book(quoteId, otherTraveller)).status).toBe(404);
      expect((await book(quoteId, host)).status).toBe(404);
      expect((await book('nope')).status).toBe(404);
      expect((await mine(otherTraveller)).body).toEqual([]);
    });

    it('refuses a quote that is no longer valid with 409', async () => {
      const quoteId = await quote(await listing());
      client.app.database
        .prepare('UPDATE quotes SET valid_until = ? WHERE id = ?')
        .run(new Date(Date.now() - 1000).toISOString(), quoteId);
      expect((await book(quoteId)).status).toBe(409);
      expect((await mine()).body).toEqual([]);
    });

    it('refuses a listing that is no longer published with 409', async () => {
      for (const move of ['suspend', 'archive']) {
        const id = await listing();
        const quoteId = await quote(id);
        expect((await client.request('POST', `/listings/${id}/${move}`, undefined, host)).status).toBe(204);
        expect((await book(quoteId)).status).toBe(409);
      }
      expect((await mine()).body).toEqual([]);
    });

    it('refuses a stay one of whose nights has been taken since the quote with 409', async () => {
      const id = await listing();
      const mineQuote = await quote(id, 10, 3);
      await booked(await quote(id, 12, 2, otherTraveller), otherTraveller);
      expect((await book(mineQuote)).status).toBe(409);
      expect((await book(await quote(id, 7, 3))).status).toBe(201);
    });

    it('refuses a stay one of whose nights the host has blocked since the quote with 409', async () => {
      const id = await listing();
      const quoteId = await quote(id, 10, 3);
      await client.request('POST', `/listings/${id}/block`, { from: inDays(11), to: inDays(12) }, host);
      expect((await book(quoteId)).status).toBe(409);
    });

    it('does not book the same quote twice', async () => {
      const quoteId = await quote(await listing());
      await booked(quoteId);
      expect((await book(quoteId)).status).toBe(409);
      expect((await mine()).body).toHaveLength(1);
    });
  });

  describe('booking twice by mistake', () => {
    const bookWithKey = (quoteId: string, key: string, token = traveller) =>
      fetch(`${client.app.address}/${client.app.apiPrefix}/bookings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'idempotency-key': key },
        body: JSON.stringify({ quoteId }),
      }).then(async response => ({ status: response.status, body: await response.json() }));

    it('answers the earlier booking’s id for the same key, and makes no new booking', async () => {
      const id = await listing();
      const quoteId = await quote(id);
      const first = await bookWithKey(quoteId, 'key-1');
      expect(first.status).toBe(201);
      const again = await bookWithKey(quoteId, 'key-1');
      expect(again).toEqual({ status: 200, body: { id: first.body.id } });
      expect((await mine()).body.map((b: { id: string }) => b.id)).toEqual([first.body.id]);
    });

    it('answers the earlier booking even once the quote is no longer valid', async () => {
      const quoteId = await quote(await listing());
      const first = await bookWithKey(quoteId, 'key-1');
      client.app.database
        .prepare('UPDATE quotes SET valid_until = ? WHERE id = ?')
        .run('2000-01-01T00:00:00Z', quoteId);
      expect(await bookWithKey(quoteId, 'key-1')).toEqual({ status: 200, body: { id: first.body.id } });
    });

    it('answers the same key from the same traveller with that booking, whatever the quote sent', async () => {
      const id = await listing();
      const first = await bookWithKey(await quote(id, 10), 'key-1');
      const other = await quote(id, 20);
      expect(await bookWithKey(other, 'key-1')).toEqual({ status: 200, body: { id: first.body.id } });
      expect((await mine()).body).toHaveLength(1);
    });

    it('makes a new booking with a new key, and keeps keys of different travellers apart', async () => {
      const id = await listing();
      const first = await bookWithKey(await quote(id, 10), 'key-1');
      const second = await bookWithKey(await quote(id, 20), 'key-2');
      expect(second.status).toBe(201);
      expect(second.body.id).not.toBe(first.body.id);
      const theirs = await bookWithKey(await quote(id, 30, 3, otherTraveller), 'key-1', otherTraveller);
      expect(theirs.status).toBe(201);
      expect(theirs.body.id).not.toBe(first.body.id);
    });

    it('makes one booking when the same request with the same key is sent many times at once', async () => {
      const quoteId = await quote(await listing());
      const answers = await Promise.all(Array.from({ length: 8 }, () => bookWithKey(quoteId, 'same')));
      const ids = new Set(answers.map(answer => answer.body.id));
      expect(ids.size).toBe(1);
      expect(answers.filter(answer => answer.status === 201)).toHaveLength(1);
      expect((await mine()).body).toHaveLength(1);
    });

    it('refuses an empty key with 400', async () => {
      const quoteId = await quote(await listing());
      expect((await bookWithKey(quoteId, '')).status).toBe(400);
      expect((await bookWithKey(quoteId, 'k'.repeat(201))).status).toBe(400);
    });
  });

  describe('booked nights are taken', () => {
    it('shows them unavailable on the calendar', async () => {
      const id = await listing();
      await booked(await quote(id, 10, 2));
      const calendar = await client.request('GET', `/listings/${id}/calendar?from=${inDays(9)}&to=${inDays(13)}`);
      expect(calendar.body).toEqual([
        { date: inDays(9), available: true },
        { date: inDays(10), available: false },
        { date: inDays(11), available: false },
        { date: inDays(12), available: true },
      ]);
    });

    it('keeps a search for any of them from finding the listing', async () => {
      const id = await listing();
      await booked(await quote(id, 10, 2));
      const found = async (from: number, nights: number) =>
        (
          await client.request(
            'GET',
            `/listings?city=Amsterdam&checkIn=${inDays(from)}&checkOut=${inDays(from + nights)}`,
          )
        ).body.map((l: { id: string }) => l.id);
      expect(await found(11, 1)).toEqual([]);
      expect(await found(8, 5)).toEqual([]);
      expect(await found(8, 2)).toEqual([id]);
      expect(await found(12, 2)).toEqual([id]);
    });

    it('gives no quote for them', async () => {
      const id = await listing();
      await booked(await quote(id, 10, 2));
      const body = { listingId: id, checkIn: inDays(11), checkOut: inDays(13), guests: 1 };
      expect((await client.request('POST', '/quotes', body, otherTraveller)).status).toBe(409);
    });

    it('keeps the host from blocking them, and leaves the other nights unblocked', async () => {
      const id = await listing();
      await booked(await quote(id, 10, 2));
      const block = await client.request('POST', `/listings/${id}/block`, { from: inDays(9), to: inDays(11) }, host);
      expect(block.status).toBe(409);
      const calendar = await client.request('GET', `/listings/${id}/calendar?from=${inDays(9)}&to=${inDays(10)}`);
      expect(calendar.body).toEqual([{ date: inDays(9), available: true }]);
      expect(
        (await client.request('POST', `/listings/${id}/block`, { from: inDays(12), to: inDays(13) }, host)).status,
      ).toBe(204);
    });
  });

  describe('never the same night twice', () => {
    it('confirms exactly one of many travellers booking the same nights at the same moment', async () => {
      const id = await listing();
      const travellers = [traveller, otherTraveller];
      for (let i = 0; i < 10; i++) travellers.push(await account(`t${i}@example.com`, ['traveller']));
      const quotes = await Promise.all(travellers.map((token, i) => quote(id, 10 + (i % 2), 3, token)));
      const answers = await Promise.all(quotes.map((quoteId, i) => book(quoteId, travellers[i])));
      expect(answers.filter(answer => answer.status === 201)).toHaveLength(1);
      expect(answers.filter(answer => answer.status === 409)).toHaveLength(travellers.length - 1);
      expect((await ofListing(id)).body).toHaveLength(1);
    });
  });

  describe('who sees a booking', () => {
    it('is the traveller who made it and the listing’s host only', async () => {
      const bookingId = await booked(await quote(await listing()));
      expect((await read(bookingId)).status).toBe(200);
      expect((await read(bookingId, host)).status).toBe(200);
      expect((await read(bookingId, otherTraveller)).status).toBe(404);
      expect((await read(bookingId, otherHost)).status).toBe(404);
      expect((await read(bookingId, '')).status).toBe(401);
      expect((await read('nope')).status).toBe(404);
    });

    it('lists the traveller’s bookings, the most recently made first', async () => {
      const first = await listing();
      const second = await listing(otherHost);
      const a = await booked(await quote(first, 20));
      const b = await booked(await quote(second, 10));
      const c = await booked(await quote(first, 5));
      await booked(await quote(first, 40, 3, otherTraveller), otherTraveller);
      const response = await mine();
      expect(response.status).toBe(200);
      expect(response.body.map((booking: { id: string }) => booking.id)).toEqual([c, b, a]);
      expect(response.body[0]).toEqual((await read(c)).body);
      expect((await mine(host)).body).toEqual([]);
      expect((await mine('')).status).toBe(401);
    });

    it('lists a listing’s bookings for its host, the most recently made first', async () => {
      const id = await listing();
      const other = await listing();
      const a = await booked(await quote(id, 20));
      const b = await booked(await quote(id, 10, 3, otherTraveller), otherTraveller);
      await booked(await quote(other, 10));
      const response = await ofListing(id);
      expect(response.status).toBe(200);
      expect(response.body.map((booking: { id: string }) => booking.id)).toEqual([b, a]);
      // The host reads it as the traveller does, but with the traveller's email to contact.
      expect(response.body[1]).toEqual((await read(a, host)).body);
    });

    it('does not list a listing’s bookings for anyone but its host', async () => {
      const id = await listing();
      await booked(await quote(id));
      expect((await ofListing(id, '')).status).toBe(401);
      expect((await ofListing(id, traveller)).status).toBe(403);
      expect((await ofListing(id, otherHost)).status).toBe(403);
      expect((await ofListing('nope')).status).toBe(404);
    });
  });
});
