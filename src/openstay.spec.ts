import { createApplication } from './app';
import { freshDatabase } from './testing';
import { Line, refundable } from './bookings';
import { addDays, today } from './dates';
import { backoff } from './notifier';

describe('openstay', () => {
  it('signs up, lists, quotes, books, and cancels through the API', async () => {
    const database = await freshDatabase();
    const app = await createApplication({ databaseUrl: database.url });
    await app.start(0);
    const call = async (method: string, path: string, token?: string, body?: unknown) => {
      const response = await fetch(`${app.address}/v1${path}`, {
        method,
        headers: {
          ...(body !== undefined && { 'content-type': 'application/json' }),
          ...(token && { authorization: `Bearer ${token}` }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : undefined };
    };
    const signUp = async (email: string, roles: string[]) => {
      expect((await call('POST', '/accounts', undefined, { email, password: 'password1', roles })).status).toBe(201);
      return (await call('POST', '/accounts/login', undefined, { email, password: 'password1' })).body.token as string;
    };
    try {
      const host = await signUp('host@test.example', ['host']);
      const guest = await signUp('guest@test.example', ['traveller']);
      expect((await call('POST', '/accounts', undefined, { email: 'x@y.z', password: 1, roles: [] })).status).toBe(400);

      const listing = { title: 'Loft', city: 'Lyon', capacity: 2, nightlyPrice: 10000, cleaningFee: 0 };
      const { id } = (await call('POST', '/listings', host, { ...listing, cancellationPolicy: 'strict' })).body;
      expect((await call('POST', `/listings/${id}/publish`, host)).status).toBe(204);
      const checkIn = addDays(today(), 3);
      const quote = await call('POST', '/quotes', guest, {
        listingId: id,
        checkIn,
        checkOut: addDays(checkIn, 1),
        guests: 1,
      });
      const booking = await call('POST', '/bookings', guest, { quoteId: quote.body.id });
      expect(booking.status).toBe(201);
      expect((await call('GET', `/listings/${id}/calendar?from=${checkIn}&to=${addDays(checkIn, 1)}`)).body).toEqual([
        { date: checkIn, available: false },
      ]);

      expect((await call('POST', `/bookings/${booking.body.id}/cancel`, guest)).status).toBe(204);
      expect((await call('GET', `/bookings/${booking.body.id}`, host)).body).toMatchObject({
        status: 'cancelled',
        cancellation: { by: 'traveller', refundable: 0 },
        refund: { amount: 0, status: 'owed' },
      });
    } finally {
      await app.stop();
      await database.drop();
    }
  });

  it('makes refundable the tax always, and the host lines by who cancels and the policy', () => {
    const lines: Line[] = [
      { label: 'Nights', for: 'host', amount: 10001 },
      { label: 'Cleaning fee', for: 'host', amount: 0 },
      { label: 'Tax', for: 'external', amount: 100 },
      { label: 'Share', for: 'platform', amount: 0 },
    ];
    expect(refundable(lines, 'strict', 'host', 0)).toBe(10101);
    expect(refundable(lines, 'moderate', 'traveller', 2)).toBe(5100);
    expect(refundable(lines, 'flexible', 'traveller', 0)).toBe(100);
    expect([1, 2, 3, 4, 9].map(backoff)).toEqual([500, 1000, 2000, 4000, 4000]);
  });
});
