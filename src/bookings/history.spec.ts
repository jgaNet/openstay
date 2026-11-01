import { openDatabase } from '../database';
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
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const TTL = 1;

describe('a booking’s history and contact', () => {
  let client: TestClient;
  let host: string;
  let traveller: string;
  let stranger: string;
  let hostId: string;
  let travellerId: string;

  async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
    const { body } = await client.request('POST', '/accounts', { email, password: 'secret-pass', roles });
    const token = (await client.request('POST', '/accounts/login', { email, password: 'secret-pass' })).body.token;
    return { token, id: body.id };
  }

  async function start(databasePath?: string) {
    client = await startTestApplication(databasePath, { bookingRequestTtlSeconds: TTL });
    ({ token: host, id: hostId } = await account('host@example.com', ['host']));
    ({ token: traveller, id: travellerId } = await account('traveller@example.com', ['traveller']));
    ({ token: stranger } = await account('stranger@example.com', ['traveller', 'host']));
  }

  beforeEach(() => start());
  afterEach(async () => {
    await client.close();
  });

  async function listing(mode = 'instant'): Promise<string> {
    const response = await client.request('POST', '/listings', description, host);
    const id = response.body.id;
    expect((await client.request('POST', `/listings/${id}/publish`, undefined, host)).status).toBe(204);
    if (mode !== 'instant') {
      expect((await client.request('PUT', `/listings/${id}/booking-mode`, { mode }, host)).status).toBe(204);
    }
    return id;
  }
  async function booked(listingId: string, from = 10): Promise<string> {
    const body = { listingId, checkIn: inDays(from), checkOut: inDays(from + 3), guests: 2 };
    const quote = await client.request('POST', '/quotes', body, traveller);
    expect(quote.status).toBe(201);
    const booking = await client.request('POST', '/bookings', { quoteId: quote.body.id }, traveller);
    expect(booking.status).toBe(201);
    return booking.body.id;
  }
  const history = (id: string, token = traveller) => client.request('GET', `/bookings/${id}/history`, undefined, token);
  const read = (id: string, token = traveller) => client.request('GET', `/bookings/${id}`, undefined, token);
  const act = (id: string, action: string, token: string) =>
    client.request('POST', `/bookings/${id}/${action}`, undefined, token);
  const statuses = async (id: string) =>
    ((await history(id)).body as { status: string; by: string | null }[]).map(({ status, by }) => [status, by]);

  describe('the history', () => {
    it('of a booking confirmed at once is one entry, confirmed by nobody, when it was made', async () => {
      const before = Date.now();
      const id = await booked(await listing());
      const response = await history(id);
      expect(response.status).toBe(200);
      expect(response.body).toEqual([{ status: 'confirmed', by: null, at: expect.any(String) }]);
      expect(Date.parse(response.body[0].at)).toBeGreaterThanOrEqual(before);
      expect(Date.parse(response.body[0].at)).toBeLessThanOrEqual(Date.now());
    });

    it('of a request starts with requested, by its traveller', async () => {
      const id = await booked(await listing('request'));
      expect(await statuses(id)).toEqual([['requested', travellerId]]);
    });

    it('keeps the host accepting, then a cancellation, in order, with who and when', async () => {
      const id = await booked(await listing('request'));
      expect((await act(id, 'accept', host)).status).toBe(200);
      expect((await act(id, 'cancel', traveller)).status).toBe(200);
      const { body } = await history(id);
      expect(body.map((e: { status: string; by: string }) => [e.status, e.by])).toEqual([
        ['requested', travellerId],
        ['confirmed', hostId],
        ['cancelled', travellerId],
      ]);
      const times = body.map((e: { at: string }) => Date.parse(e.at));
      expect([...times].sort((a, b) => a - b)).toEqual(times);
      expect(body[2].at).toBe((await read(id)).body.cancellation.at);
    });

    it('keeps the host declining, and the host cancelling', async () => {
      const declined = await booked(await listing('request'));
      expect((await act(declined, 'decline', host)).status).toBe(200);
      expect(await statuses(declined)).toEqual([
        ['requested', travellerId],
        ['declined', hostId],
      ]);
      const cancelled = await booked(await listing(), 20);
      expect((await act(cancelled, 'cancel', host)).status).toBe(200);
      expect(await statuses(cancelled)).toEqual([
        ['confirmed', null],
        ['cancelled', hostId],
      ]);
    });

    it('ends with expired, by nobody, when the request expired', async () => {
      const id = await booked(await listing('request'));
      await pause(TTL * 1000 + 100);
      const { body } = await history(id);
      expect(body.map((e: { status: string; by: string }) => [e.status, e.by])).toEqual([
        ['requested', travellerId],
        ['expired', null],
      ]);
      expect(Date.parse(body[1].at)).toBeGreaterThan(Date.parse(body[0].at));
      expect(Date.parse(body[1].at)).toBeLessThanOrEqual(Date.now());
    });

    it('is read by the traveller and the host; to anyone else it does not exist, and needs signing in', async () => {
      const id = await booked(await listing());
      expect((await history(id, host)).body).toEqual((await history(id)).body);
      expect((await history(id, stranger)).status).toBe(404);
      expect((await history('no-such-booking')).status).toBe(404);
      expect((await client.request('GET', `/bookings/${id}/history`)).status).toBe(401);
    });

    it('is kept across a restart', async () => {
      await client.close();
      const database = temporaryDatabase();
      await start(database.path);
      const id = await booked(await listing('request'));
      await act(id, 'accept', host);
      const before = (await history(id)).body;
      await client.close();
      client = await startTestApplication(database.path);
      expect((await history(id)).body).toEqual(before);
      await client.close();
      database.remove();
      await start();
    });

    it('of bookings made before it was kept starts from the state they were in', async () => {
      await client.close();
      const database = temporaryDatabase();
      await start(database.path);
      const requested = await booked(await listing('request'), 10);
      const confirmed = await booked(await listing(), 10);
      const cancelled = await booked(await listing(), 10);
      await act(cancelled, 'cancel', host);
      const declined = await booked(await listing('request'), 10);
      await act(declined, 'decline', host);
      const createdAt = (id: string) =>
        (db.prepare('SELECT created_at FROM bookings WHERE id = ?').get(id) as { created_at: string }).created_at;
      await client.close();

      // Back to the schema before histories were kept (and notices, which came after).
      let db = openDatabase(database.path);
      const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
      db.exec(`DROP TABLE notices; DROP TABLE booking_events; PRAGMA user_version = ${version - 2};`);
      db.close();

      client = await startTestApplication(database.path);
      db = client.app.database;
      expect((await history(requested)).body).toEqual([
        { status: 'requested', by: travellerId, at: createdAt(requested) },
      ]);
      expect((await history(confirmed)).body).toEqual([{ status: 'confirmed', by: null, at: createdAt(confirmed) }]);
      expect((await history(declined)).body).toEqual([{ status: 'declined', by: hostId, at: createdAt(declined) }]);
      expect((await history(cancelled)).body).toEqual([
        { status: 'cancelled', by: hostId, at: (await read(cancelled)).body.cancellation.at },
      ]);
      await client.close();
      database.remove();
      await start();
    });
  });

  describe('contact', () => {
    it('shows, once confirmed, the traveller’s email to the host and the host’s to the traveller', async () => {
      const id = await booked(await listing());
      expect((await read(id)).body.contact).toEqual({ email: 'host@example.com' });
      expect((await read(id, host)).body.contact).toEqual({ email: 'traveller@example.com' });
    });

    it('is not shown while a request waits, and shown once the host accepts it', async () => {
      const id = await booked(await listing('request'));
      expect((await read(id)).body.contact ?? null).toBeNull();
      expect((await read(id, host)).body.contact ?? null).toBeNull();
      const accepted = await act(id, 'accept', host);
      expect(accepted.body.contact).toEqual({ email: 'traveller@example.com' });
      expect((await read(id)).body.contact).toEqual({ email: 'host@example.com' });
    });

    it('is never shown for a declined or an expired request', async () => {
      const declined = await booked(await listing('request'));
      await act(declined, 'decline', host);
      const expired = await booked(await listing('request'));
      await pause(TTL * 1000 + 100);
      for (const id of [declined, expired]) {
        for (const token of [traveller, host]) {
          expect((await read(id, token)).body.contact ?? null).toBeNull();
        }
      }
    });

    it('is still shown once a confirmed booking is cancelled', async () => {
      const id = await booked(await listing());
      await act(id, 'cancel', traveller);
      expect((await read(id)).body.contact).toEqual({ email: 'host@example.com' });
      expect((await read(id, host)).body.contact).toEqual({ email: 'traveller@example.com' });
    });

    it('is the other party’s in the traveller’s and the listing’s bookings too', async () => {
      const listingId = await listing();
      await booked(listingId);
      expect((await client.request('GET', '/bookings/mine', undefined, traveller)).body[0].contact).toEqual({
        email: 'host@example.com',
      });
      const ofListing = await client.request('GET', `/listings/${listingId}/bookings`, undefined, host);
      expect(ofListing.body[0].contact).toEqual({ email: 'traveller@example.com' });
    });
  });
});
