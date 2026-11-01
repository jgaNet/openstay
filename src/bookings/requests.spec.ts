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

describe('requests to book', () => {
  let client: TestClient;
  let host: string;
  let otherHost: string;
  let traveller: string;
  let otherTraveller: string;

  async function account(email: string, roles: string[]): Promise<string> {
    await client.request('POST', '/accounts', { email, password: 'secret-pass', roles });
    return (await client.request('POST', '/accounts/login', { email, password: 'secret-pass' })).body.token;
  }

  async function start(options: { databasePath?: string; bookingRequestTtlSeconds?: number } = {}) {
    client = await startTestApplication(options.databasePath, {
      bookingRequestTtlSeconds: options.bookingRequestTtlSeconds,
    });
    host = await account('host@example.com', ['host']);
    otherHost = await account('other-host@example.com', ['host']);
    traveller = await account('traveller@example.com', ['traveller']);
    otherTraveller = await account('other@example.com', ['traveller']);
  }

  afterEach(async () => {
    await client.close();
  });

  const setMode = (id: string, mode: unknown, token = host) =>
    client.request('PUT', `/listings/${id}/booking-mode`, { mode }, token);
  async function listing(mode = 'request'): Promise<string> {
    const response = await client.request('POST', '/listings', description, host);
    expect(response.status).toBe(201);
    expect((await client.request('POST', `/listings/${response.body.id}/publish`, undefined, host)).status).toBe(204);
    if (mode !== 'instant') expect((await setMode(response.body.id, mode)).status).toBe(204);
    return response.body.id;
  }
  const stay = (from: number, nights: number) => ({ checkIn: inDays(from), checkOut: inDays(from + nights) });
  const askQuote = (listingId: string, from = 10, nights = 3, token = traveller) =>
    client.request('POST', '/quotes', { listingId, ...stay(from, nights), guests: 2 }, token);
  async function quote(listingId: string, from = 10, nights = 3, token = traveller): Promise<string> {
    const response = await askQuote(listingId, from, nights, token);
    expect(response.status).toBe(201);
    return response.body.id;
  }
  const book = (quoteId: string, token = traveller) => client.request('POST', '/bookings', { quoteId }, token);
  async function booked(quoteId: string, token = traveller): Promise<string> {
    const response = await book(quoteId, token);
    expect(response.status).toBe(201);
    return response.body.id;
  }
  const read = (id: string, token = traveller) => client.request('GET', `/bookings/${id}`, undefined, token);
  const accept = (id: string, token = host) => client.request('POST', `/bookings/${id}/accept`, undefined, token);
  const decline = (id: string, token = host) => client.request('POST', `/bookings/${id}/decline`, undefined, token);
  const calendar = async (id: string, from = 10, nights = 3) =>
    (await client.request('GET', `/listings/${id}/calendar?from=${inDays(from)}&to=${inDays(from + nights)}`)).body;
  const found = async (id: string, from = 10, nights = 3) => {
    const { checkIn, checkOut } = stay(from, nights);
    const response = await client.request('GET', `/listings?city=Amsterdam&checkIn=${checkIn}&checkOut=${checkOut}`);
    return (response.body as { id: string }[]).some(listing => listing.id === id);
  };
  const block = (id: string, from = 10, nights = 3) =>
    client.request('POST', `/listings/${id}/block`, { from: inDays(from), to: inDays(from + nights) }, host);

  describe('the booking mode', () => {
    beforeEach(() => start());

    it('is instant until the host says otherwise', async () => {
      const id = await listing('instant');
      expect((await client.request('GET', `/listings/${id}`)).body.bookingMode).toBe('instant');
      const bookingId = await booked(await quote(id));
      expect((await read(bookingId)).body.status).toBe('confirmed');
    });

    it('is set by the host, and read with the listing', async () => {
      const id = await listing('instant');
      expect(await setMode(id, 'request')).toEqual({ status: 204, body: undefined });
      expect((await client.request('GET', `/listings/${id}`)).body.bookingMode).toBe('request');
      expect((await setMode(id, 'instant')).status).toBe(204);
      expect((await client.request('GET', `/listings/${id}`)).body.bookingMode).toBe('instant');
    });

    it('is kept across a restart', async () => {
      await client.close();
      const database = temporaryDatabase();
      await start({ databasePath: database.path });
      const id = await listing();
      await client.close();
      client = await startTestApplication(database.path);
      expect((await client.request('GET', `/listings/${id}`)).body.bookingMode).toBe('request');
      await client.close();
      database.remove();
      await start();
    });

    it('refuses a mode that is neither instant nor request with 422, and no mode with 400', async () => {
      const id = await listing('instant');
      expect((await setMode(id, 'later')).status).toBe(422);
      expect((await setMode(id, 7)).status).toBe(400);
      expect((await client.request('PUT', `/listings/${id}/booking-mode`, {}, host)).status).toBe(400);
      expect((await client.request('GET', `/listings/${id}`)).body.bookingMode).toBe('instant');
    });

    it('is set by the listing’s host only', async () => {
      const id = await listing('instant');
      expect((await client.request('PUT', `/listings/${id}/booking-mode`, { mode: 'request' })).status).toBe(401);
      expect((await setMode(id, 'request', otherHost)).status).toBe(403);
      expect((await setMode(id, 'request', traveller)).status).toBe(403);
      expect((await setMode('no-such-listing', 'request')).status).toBe(404);
      expect((await client.request('GET', `/listings/${id}`)).body.bookingMode).toBe('instant');
    });

    it('leaves a request already made a request, and a confirmed booking confirmed', async () => {
      const id = await listing();
      const requestId = await booked(await quote(id));
      await setMode(id, 'instant');
      expect((await read(requestId)).body.status).toBe('requested');
      const confirmedId = await booked(await quote(id, 20));
      expect((await read(confirmedId)).body.status).toBe('confirmed');
      await setMode(id, 'request');
      expect((await read(confirmedId)).body.status).toBe('confirmed');
    });
  });

  describe('a request', () => {
    beforeEach(() => start());

    it('is made, not confirmed, when booking a listing in request mode, and says when it expires', async () => {
      const id = await listing();
      const before = Date.now();
      const created = await book(await quote(id));
      expect(created.status).toBe(201);
      expect(Object.keys(created.body)).toEqual(['id']);
      const { body } = await read(created.body.id);
      expect(body.status).toBe('requested');
      expect(body.total).toBe(39000);
      const expiresAt = Date.parse(body.expiresAt);
      expect(expiresAt).toBeGreaterThanOrEqual(before + 86400 * 1000);
      expect(expiresAt).toBeLessThanOrEqual(Date.now() + 86400 * 1000);
      expect((await read(created.body.id, host)).body).toEqual(body);
    });

    it('holds its nights: nobody else books or quotes them', async () => {
      const id = await listing('instant');
      const quoteId = await quote(id, 10, 3, otherTraveller);
      await setMode(id, 'request');
      await booked(await quote(id));
      expect((await askQuote(id, 11, 1, otherTraveller)).status).toBe(409);
      expect((await book(quoteId, otherTraveller)).status).toBe(409);
      expect((await askQuote(id, 13, 2, otherTraveller)).status).toBe(201);
    });

    it('holds its nights: the calendar shows them taken and the host cannot block them', async () => {
      const id = await listing();
      await booked(await quote(id, 10, 2));
      expect((await calendar(id, 9, 4)).map((night: { available: boolean }) => night.available)).toEqual([
        true,
        false,
        false,
        true,
      ]);
      expect((await block(id, 11, 2)).status).toBe(409);
      expect((await block(id, 12, 2)).status).toBe(204);
    });

    it('holds its nights: a search for them does not find the listing', async () => {
      const id = await listing();
      expect(await found(id)).toBe(true);
      await booked(await quote(id));
      expect(await found(id, 12, 2)).toBe(false);
      expect(await found(id, 13, 2)).toBe(true);
    });

    it('is listed with the traveller’s and the listing’s bookings', async () => {
      const id = await listing();
      const bookingId = await booked(await quote(id));
      const mine = (await client.request('GET', '/bookings/mine', undefined, traveller)).body;
      expect(mine.map((b: { id: string; status: string }) => [b.id, b.status])).toEqual([[bookingId, 'requested']]);
      const ofListing = (await client.request('GET', `/listings/${id}/bookings`, undefined, host)).body;
      expect(ofListing[0].expiresAt).toBe(mine[0].expiresAt);
    });
  });

  describe('the host decides', () => {
    beforeEach(() => start());

    it('accepts: the booking is confirmed and its nights stay taken', async () => {
      const id = await listing();
      const bookingId = await booked(await quote(id));
      const accepted = await accept(bookingId);
      expect(accepted.status).toBe(200);
      expect(accepted.body.status).toBe('confirmed');
      expect(accepted.body.expiresAt).toBeUndefined();
      // The host who accepted reads the traveller's email; the traveller reads the host's.
      expect((await read(bookingId, host)).body).toEqual(accepted.body);
      expect((await read(bookingId)).body).toEqual({ ...accepted.body, contact: { email: 'host@example.com' } });
      expect((await askQuote(id, 10, 3, otherTraveller)).status).toBe(409);
      expect((await block(id)).status).toBe(409);
      expect(await found(id)).toBe(false);
    });

    it('declines: the booking is declined and its nights are free again', async () => {
      const id = await listing();
      const bookingId = await booked(await quote(id));
      const declined = await decline(bookingId);
      expect(declined.status).toBe(200);
      expect(declined.body.status).toBe('declined');
      expect(declined.body.expiresAt).toBeUndefined();
      expect((await read(bookingId)).body.status).toBe('declined');
      expect((await calendar(id)).every((night: { available: boolean }) => night.available)).toBe(true);
      expect(await found(id)).toBe(true);
      expect((await block(id)).status).toBe(204);
      await client.request('POST', `/listings/${id}/unblock`, { from: inDays(10), to: inDays(13) }, host);
      const otherId = await booked(await quote(id, 10, 3, otherTraveller), otherTraveller);
      expect((await read(otherId, otherTraveller)).body.status).toBe('requested');
    });

    it('is the listing’s host only: the traveller is refused with 403, anyone else with 404', async () => {
      const id = await listing();
      const bookingId = await booked(await quote(id));
      expect((await client.request('POST', `/bookings/${bookingId}/accept`)).status).toBe(401);
      expect((await accept(bookingId, traveller)).status).toBe(403);
      expect((await decline(bookingId, traveller)).status).toBe(403);
      expect((await accept(bookingId, otherHost)).status).toBe(404);
      expect((await decline(bookingId, otherTraveller)).status).toBe(404);
      expect((await accept('no-such-booking')).status).toBe(404);
      expect((await read(bookingId)).body.status).toBe('requested');
    });

    it('only while the request waits: a decided request or a confirmed booking is refused with 409', async () => {
      const id = await listing();
      const acceptedId = await booked(await quote(id));
      await accept(acceptedId);
      expect((await accept(acceptedId)).status).toBe(409);
      expect((await decline(acceptedId)).status).toBe(409);
      expect((await read(acceptedId)).body.status).toBe('confirmed');

      const declinedId = await booked(await quote(id, 20));
      await decline(declinedId);
      expect((await accept(declinedId)).status).toBe(409);
      expect((await decline(declinedId)).status).toBe(409);
      expect((await read(declinedId)).body.status).toBe('declined');

      await setMode(id, 'instant');
      const instantId = await booked(await quote(id, 30));
      expect((await accept(instantId)).status).toBe(409);
      expect((await decline(instantId)).status).toBe(409);
    });

    it('decides once when accepting and declining at the same moment', async () => {
      const id = await listing();
      const bookingId = await booked(await quote(id));
      const answers = await Promise.all([accept(bookingId), decline(bookingId), accept(bookingId)]);
      expect(answers.filter(answer => answer.status === 200)).toHaveLength(1);
      expect(answers.filter(answer => answer.status === 409)).toHaveLength(2);
    });
  });

  describe('a request expires', () => {
    const TTL = 1;
    beforeEach(() => start({ bookingRequestTtlSeconds: TTL }));

    async function expiredRequest(listingId: string): Promise<string> {
      const bookingId = await booked(await quote(listingId));
      expect((await read(bookingId)).body.status).toBe('requested');
      await pause(TTL * 1000 + 100);
      return bookingId;
    }

    it('reads as expired as soon as its time has passed, without anyone acting on it', async () => {
      const id = await listing();
      const bookingId = await expiredRequest(id);
      const { body } = await read(bookingId);
      expect(body.status).toBe('expired');
      expect(body.expiresAt).toBeUndefined();
      expect((await read(bookingId, host)).body.status).toBe('expired');
      const mine = (await client.request('GET', '/bookings/mine', undefined, traveller)).body;
      expect(mine[0].status).toBe('expired');
    });

    it('frees its nights for the calendar, search, quotes, blocking and other bookings', async () => {
      const id = await listing();
      await expiredRequest(id);
      expect((await calendar(id)).every((night: { available: boolean }) => night.available)).toBe(true);
      expect(await found(id)).toBe(true);
      const otherId = await booked(await quote(id, 10, 3, otherTraveller), otherTraveller);
      expect((await read(otherId, otherTraveller)).body.status).toBe('requested');
    });

    it('lets the host block its nights once expired', async () => {
      const id = await listing();
      await expiredRequest(id);
      expect((await block(id)).status).toBe(204);
    });

    it('refuses accepting or declining it with 409', async () => {
      const id = await listing();
      const bookingId = await expiredRequest(id);
      expect((await accept(bookingId)).status).toBe(409);
      expect((await decline(bookingId)).status).toBe(409);
      expect((await read(bookingId)).body.status).toBe('expired');
    });

    it('stays expired after another booking takes its nights', async () => {
      const id = await listing();
      const quoteId = await quote(id, 10, 3, otherTraveller);
      const bookingId = await expiredRequest(id);
      const otherId = await booked(quoteId, otherTraveller);
      expect((await accept(otherId)).body.status).toBe('confirmed');
      expect((await read(bookingId)).body.status).toBe('expired');
      expect((await accept(bookingId)).status).toBe(409);
    });
  });

  describe('the time a request waits', () => {
    it('refuses a BOOKING_REQUEST_TTL_SECONDS that is not a number of seconds above 0', async () => {
      await expect(startTestApplication(undefined, { bookingRequestTtlSeconds: 0 })).rejects.toThrow(
        'BOOKING_REQUEST_TTL_SECONDS',
      );
      await expect(startTestApplication(undefined, { bookingRequestTtlSeconds: NaN })).rejects.toThrow(
        'BOOKING_REQUEST_TTL_SECONDS',
      );
      await start();
    });
  });
});
