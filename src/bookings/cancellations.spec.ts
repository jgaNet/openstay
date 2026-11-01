import { openDatabase } from '../database';
import { startTestApplication, temporaryDatabase, TestClient } from '../testing';
import { cancelBooking } from './bookings';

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

describe('cancelling a booking', () => {
  let client: TestClient;
  let host: string;
  let otherHost: string;
  let traveller: string;
  let otherTraveller: string;

  async function account(email: string, roles: string[]): Promise<string> {
    await client.request('POST', '/accounts', { email, password: 'secret-pass', roles });
    return (await client.request('POST', '/accounts/login', { email, password: 'secret-pass' })).body.token;
  }

  async function start(databasePath?: string) {
    client = await startTestApplication(databasePath);
    host = await account('host@example.com', ['host']);
    otherHost = await account('other-host@example.com', ['host']);
    traveller = await account('traveller@example.com', ['traveller']);
    otherTraveller = await account('other@example.com', ['traveller']);
  }

  beforeEach(() => start());
  afterEach(async () => {
    await client.close();
  });

  async function listing(policy = 'moderate', { touristTax = 150, mode = 'instant' } = {}): Promise<string> {
    const response = await client.request('POST', '/listings', { ...description, cancellationPolicy: policy }, host);
    expect(response.status).toBe(201);
    const id = response.body.id;
    expect((await client.request('POST', `/listings/${id}/publish`, undefined, host)).status).toBe(204);
    const tax = await client.request('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: touristTax }, host);
    expect(tax.status).toBe(204);
    if (mode !== 'instant') {
      expect((await client.request('PUT', `/listings/${id}/booking-mode`, { mode }, host)).status).toBe(204);
    }
    return id;
  }
  /** Books 3 nights for 2 guests, `from` days from today: 36000 + 3000 for the host, 900 of tax. */
  async function booked(listingId: string, from = 10): Promise<string> {
    const body = { listingId, checkIn: inDays(from), checkOut: inDays(from + 3), guests: 2 };
    const quote = await client.request('POST', '/quotes', body, traveller);
    expect(quote.status).toBe(201);
    const booking = await client.request('POST', '/bookings', { quoteId: quote.body.id }, traveller);
    expect(booking.status).toBe(201);
    return booking.body.id;
  }
  const cancel = (id: string, token = traveller) => client.request('POST', `/bookings/${id}/cancel`, undefined, token);
  const read = (id: string, token = traveller) => client.request('GET', `/bookings/${id}`, undefined, token);

  describe('by the traveller', () => {
    it('makes the booking cancelled, says who, when and what is refundable, and owes it back', async () => {
      const id = await booked(await listing('moderate'), 10);
      const before = Date.now();
      const response = await cancel(id);
      expect(response.status).toBe(200);
      expect(response.body.status).toBe('cancelled');
      const { body } = await read(id);
      expect(body).toEqual(response.body);
      expect(body.status).toBe('cancelled');
      expect(body.cancellation).toEqual({ by: 'traveller', at: expect.any(String), refundable: 39900 });
      expect(Date.parse(body.cancellation.at)).toBeGreaterThanOrEqual(before);
      expect(Date.parse(body.cancellation.at)).toBeLessThanOrEqual(Date.now());
      expect(body.refund).toEqual({ amount: 39900, status: 'owed' });
      expect(body.total).toBe(39900);
    });

    it('follows the booking’s policy by the days left before the check-in', async () => {
      const cases: [string, number, number][] = [
        ['flexible', 1, 39900],
        ['flexible', 0, 900],
        ['moderate', 5, 39900],
        ['moderate', 4, 19500 + 900],
        ['moderate', 0, 900],
        ['strict', 7, 19500 + 900],
        ['strict', 6, 900],
      ];
      for (const [policy, days, refundable] of cases) {
        const id = await booked(await listing(policy), days);
        const { body } = await cancel(id);
        expect({ policy, days, refundable: body.cancellation.refundable }).toEqual({ policy, days, refundable });
        expect(body.refund.amount).toBe(refundable);
      }
    });

    it('keeps the policy the booking was made under when the host changes the listing’s', async () => {
      const listingId = await listing('flexible');
      const id = await booked(listingId, 4);
      const change = await client.request(
        'PUT',
        `/listings/${listingId}`,
        { ...description, cancellationPolicy: 'strict' },
        host,
      );
      expect(change.status).toBe(204);
      expect((await cancel(id)).body.cancellation.refundable).toBe(39900);
    });
  });

  describe('by the host', () => {
    it('makes everything refundable, whatever the policy and the day', async () => {
      const id = await booked(await listing('strict'), 0);
      const response = await cancel(id, host);
      expect(response.status).toBe(200);
      expect(response.body.cancellation).toMatchObject({ by: 'host', refundable: 39900 });
      expect(response.body.refund).toEqual({ amount: 39900, status: 'owed' });
      expect((await read(id)).body.cancellation.by).toBe('host');
    });
  });

  describe('who cancels', () => {
    it('is the traveller or the listing’s host only', async () => {
      const id = await booked(await listing());
      expect((await client.request('POST', `/bookings/${id}/cancel`)).status).toBe(401);
      expect((await cancel(id, otherTraveller)).status).toBe(404);
      expect((await cancel(id, otherHost)).status).toBe(404);
      expect((await cancel('no-such-booking')).status).toBe(404);
      expect((await read(id)).body.status).toBe('confirmed');
    });
  });

  describe('what is cancelled', () => {
    it('is a booking cancelled only once, refused with 409 the second time', async () => {
      const id = await booked(await listing());
      expect((await cancel(id)).status).toBe(200);
      expect((await cancel(id)).status).toBe(409);
      expect((await cancel(id, host)).status).toBe(409);
      expect((await read(id)).body.cancellation.by).toBe('traveller');
    });

    it('is a confirmed booking only: a request, declined or not, is refused with 409', async () => {
      const listingId = await listing('moderate', { mode: 'request' });
      const requested = await booked(listingId, 10);
      expect((await cancel(requested)).status).toBe(409);
      expect((await client.request('POST', `/bookings/${requested}/decline`, undefined, host)).status).toBe(200);
      expect((await cancel(requested)).status).toBe(409);
      expect((await read(requested)).body.status).toBe('declined');
    });

    it('is not a booking whose stay is over', async () => {
      await client.close();
      const database = temporaryDatabase();
      await start(database.path);
      const id = await booked(await listing(), 1);
      const db = openDatabase(database.path);
      try {
        expect(() => cancelBooking(db, id, 'anyone')).toThrow(expect.objectContaining({ statusCode: 404 }));
        const travellerId = (await client.request('GET', '/accounts/me', undefined, traveller)).body.id;
        const later = new Date(Date.now() + 4 * DAY);
        expect(() => cancelBooking(db, id, travellerId, later)).toThrow(expect.objectContaining({ statusCode: 409 }));
        expect((await read(id)).body.status).toBe('confirmed');
      } finally {
        db.close();
      }
      await client.close();
      database.remove();
      await start();
    });
  });

  describe('after the cancellation', () => {
    it('frees its nights for the calendar, search, quotes and other bookings', async () => {
      const listingId = await listing();
      const id = await booked(listingId, 10);
      await cancel(id);
      const calendar = await client.request(
        'GET',
        `/listings/${listingId}/calendar?from=${inDays(10)}&to=${inDays(13)}`,
      );
      expect((calendar.body as { available: boolean }[]).map(night => night.available)).toEqual([true, true, true]);
      const search = await client.request(
        'GET',
        `/listings?city=Amsterdam&checkIn=${inDays(10)}&checkOut=${inDays(13)}`,
      );
      expect((search.body as { id: string }[]).map(found => found.id)).toContain(listingId);
      const again = await booked(listingId, 10);
      expect((await read(again)).body.status).toBe('confirmed');
      expect((await read(id)).body.status).toBe('cancelled');
    });

    it('reads the same in the traveller’s and the host’s lists, and across a restart', async () => {
      await client.close();
      const database = temporaryDatabase();
      await start(database.path);
      const listingId = await listing();
      const id = await booked(listingId);
      const cancelled = (await cancel(id, host)).body;
      // Each reads it the same, but with the other party's email to contact.
      const asTraveller = { ...cancelled, contact: { email: 'host@example.com' } };
      expect((await client.request('GET', '/bookings/mine', undefined, traveller)).body).toEqual([asTraveller]);
      expect((await client.request('GET', `/listings/${listingId}/bookings`, undefined, host)).body).toEqual([
        cancelled,
      ]);
      await client.close();
      client = await startTestApplication(database.path);
      expect((await read(id)).body).toEqual(asTraveller);
      await client.close();
      database.remove();
      await start();
    });

    it('leaves a booking never cancelled without cancellation or refund', async () => {
      const { body } = await read(await booked(await listing()));
      expect(body.status).toBe('confirmed');
      expect(body).not.toHaveProperty('cancellation');
      expect(body).not.toHaveProperty('refund');
    });
  });
});
