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

describe('cancelling a booking', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;
  let otherTraveller: Signed;

  async function start(options: { bookingRequestTtlSeconds?: number } = {}): Promise<Application> {
    const started = await createApplication({ databaseUrl: await testDatabaseUrl(), ...options });
    await started.start(0);
    return started;
  }

  async function send(method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app.address}/${app.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  async function signInEveryone(): Promise<void> {
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    otherTraveller = await signIn('someone@example.com', ['traveller']);
  }

  /**
   * A published listing of the host's. It takes an instant booking unless `mode` says otherwise, and its prices, policy
   * and tourist tax are as given.
   */
  async function listingWith(
    options: {
      cancellationPolicy?: string;
      nightlyPrice?: number;
      cleaningFee?: number;
      touristTax?: number;
      mode?: 'instant' | 'request';
    } = {},
  ): Promise<string> {
    const { cancellationPolicy = 'moderate', nightlyPrice = 12000, cleaningFee = 2500, touristTax = 300 } = options;
    const { mode = 'instant' } = options;
    const id = (
      await send('POST', '/listings', { ...description, cancellationPolicy, nightlyPrice, cleaningFee }, host.token)
    ).body.id;
    await send('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: touristTax }, host.token);
    await send('PUT', `/listings/${id}/booking-mode`, { mode }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  /**
   * Books a stay of `nights` nights for `guests` guests, from `daysAhead` days from today, by `signed`, and answers the
   * booking's id. The booking is confirmed, or waiting, as its listing takes it.
   */
  async function bookStay(
    listingId: string,
    { daysAhead = 10, nights = 3, guests = 2, signed = traveller } = {},
  ): Promise<string> {
    const quote = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(daysAhead), checkOut: dayFromToday(daysAhead + nights), guests },
      signed.token,
    );
    expect(quote.status).toBe(201);
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, signed.token);
    expect(booked.status).toBe(201);
    return booked.body.id;
  }

  const read = (id: string, signed: Signed = traveller) => send('GET', `/bookings/${id}`, undefined, signed.token);
  const cancel = (id: string, signed: Signed = traveller) =>
    send('POST', `/bookings/${id}/cancel`, undefined, signed.token);

  beforeEach(async () => {
    app = await start();
    await signInEveryone();
  });

  afterEach(async () => {
    await app.stop();
  });

  // Each stay below is 2 guests for 3 nights: the host's lines are 38500 (36000 for the nights, 2500 cleaning), the
  // tourist tax 1800 (300 per guest per night), the total 40300. Half of the host's lines is 19250.
  describe('what the cancellation answers', () => {
    it('answers the booking as cancelled by the traveller, with when, and what is owed; the refund is owed, not refunded', async () => {
      const id = await bookStay(await listingWith({ cancellationPolicy: 'flexible' }));
      const before = (await read(id)).body;
      expect(before).not.toHaveProperty('cancellation');
      expect(before).not.toHaveProperty('refund');

      const started = Date.now();
      const cancelled = await cancel(id);
      expect(cancelled.status).toBe(200);
      expect(cancelled.body).toEqual({
        ...before,
        status: 'cancelled',
        // Nothing was paid, so nothing is due any more.
        payment: null,
        cancellation: { by: 'traveller', at: expect.any(String), refundable: 40300 },
        refund: { amount: 40300, status: 'owed' },
      });
      const at = Date.parse(cancelled.body.cancellation.at);
      expect(at).toBeGreaterThanOrEqual(started - 1000);
      expect(at).toBeLessThanOrEqual(Date.now());
    });

    it('reads back the cancelled booking the same, for the traveller and for the host, each with the other’s contact', async () => {
      const id = await bookStay(await listingWith());
      const cancelled = (await cancel(id)).body;
      expect((await read(id)).body).toEqual({ ...cancelled, contact: { email: 'host@example.com' } });
      expect((await read(id, host)).body).toEqual({ ...cancelled, contact: { email: 'traveller@example.com' } });
    });

    it('shows the cancelled booking in the traveller’s own list, with its status', async () => {
      const id = await bookStay(await listingWith());
      await cancel(id);
      const mine = (await send('GET', '/bookings/mine', undefined, traveller.token)).body;
      expect(mine.find((booking: { id: string }) => booking.id === id).status).toBe('cancelled');
    });
  });

  describe('what is owed back when the traveller cancels', () => {
    it.each<[string, number, number]>([
      ['flexible', 10, 40300],
      ['flexible', 1, 40300],
      ['flexible', 0, 1800],
      ['moderate', 30, 40300],
      ['moderate', 5, 40300],
      ['moderate', 4, 21050],
      ['moderate', 1, 21050],
      ['moderate', 0, 1800],
      ['strict', 30, 21050],
      ['strict', 7, 21050],
      ['strict', 6, 1800],
      ['strict', 0, 1800],
    ])('under %s, cancelled %i days before check-in, owes %i back', async (cancellationPolicy, daysAhead, owed) => {
      const id = await bookStay(await listingWith({ cancellationPolicy }), { daysAhead });
      const cancelled = await cancel(id);
      expect(cancelled.body.cancellation.refundable).toBe(owed);
      expect(cancelled.body.refund).toEqual({ amount: owed, status: 'owed' });
    });

    it('owes half of the host’s lines rounded down to the cent', async () => {
      const id = await bookStay(
        await listingWith({ cancellationPolicy: 'strict', nightlyPrice: 12001, cleaningFee: 0, touristTax: 0 }),
        { daysAhead: 7, nights: 1, guests: 1 },
      );
      expect((await cancel(id)).body.refund.amount).toBe(6000);
    });

    it('keeps the policy the booking was made under, when the host changes the listing afterwards', async () => {
      const listingId = await listingWith({ cancellationPolicy: 'moderate' });
      const id = await bookStay(listingId, { daysAhead: 3 });
      await send('PUT', `/listings/${listingId}`, { ...description, cancellationPolicy: 'strict' }, host.token);

      expect((await cancel(id)).body.refund.amount).toBe(21050);
    });
  });

  describe('what is owed back when the host cancels', () => {
    it('owes the whole total, whatever the policy and the days to check-in, and says the host cancelled', async () => {
      const id = await bookStay(await listingWith({ cancellationPolicy: 'strict' }), { daysAhead: 0 });
      const cancelled = await cancel(id, host);
      expect(cancelled.status).toBe(200);
      expect(cancelled.body.cancellation).toEqual({ by: 'host', at: expect.any(String), refundable: 40300 });
      expect(cancelled.body.refund).toEqual({ amount: 40300, status: 'owed' });
    });
  });

  describe('who may cancel, and when', () => {
    it('lets only the traveller who made the booking and the host of its listing cancel it: anyone else is told there is no such booking', async () => {
      const id = await bookStay(await listingWith());
      expect((await cancel(id, otherTraveller)).status).toBe(404);
      expect((await cancel(id, otherHost)).status).toBe(404);
      expect((await read(id)).body.status).toBe('confirmed');
    });

    it('refuses a cancellation that is not signed in with 401, and a booking that does not exist with 404', async () => {
      const id = await bookStay(await listingWith());
      expect((await send('POST', `/bookings/${id}/cancel`)).status).toBe(401);
      expect((await cancel('00000000-0000-4000-8000-000000000000')).status).toBe(404);
    });

    it('cancels a booking once: a second cancellation, by either party, is refused with 409 and changes nothing', async () => {
      const id = await bookStay(await listingWith());
      const first = (await cancel(id)).body;

      const again = await cancel(id);
      expect(again.status).toBe(409);
      expect(again.body).toEqual({ error: 'the booking is already cancelled' });
      expect((await cancel(id, host)).status).toBe(409);
      expect((await read(id)).body).toEqual(first);
    });

    it('refuses to cancel a request still waiting for its host, with 409, and it stays a request', async () => {
      const id = await bookStay(await listingWith({ mode: 'request' }));
      const refused = await cancel(id);
      expect(refused.status).toBe(409);
      expect(refused.body).toEqual({ error: 'only a confirmed booking can be cancelled' });
      expect((await read(id)).body.status).toBe('requested');
    });

    it('refuses to cancel a request its host declined, with 409', async () => {
      const id = await bookStay(await listingWith({ mode: 'request' }));
      await send('POST', `/bookings/${id}/decline`, undefined, host.token);
      expect((await cancel(id)).status).toBe(409);
      expect((await read(id)).body.status).toBe('declined');
    });

    it('refuses to cancel a request that expired before it was decided, with 409', async () => {
      await app.stop();
      app = await start({ bookingRequestTtlSeconds: 1 });
      await signInEveryone();

      const id = await bookStay(await listingWith({ mode: 'request' }));
      await pastOneSecond();
      expect((await cancel(id)).status).toBe(409);
      expect((await read(id)).body.status).toBe('expired');
    });
  });

  describe('after the cancellation', () => {
    it('frees its nights: the calendar shows them available, and another traveller can book them', async () => {
      const listingId = await listingWith();
      const id = await bookStay(listingId, { daysAhead: 10, nights: 3 });
      expect((await cancel(id)).status).toBe(200);

      const calendar = await send(
        'GET',
        `/listings/${listingId}/calendar?from=${dayFromToday(10)}&to=${dayFromToday(13)}`,
        undefined,
        otherTraveller.token,
      );
      expect(calendar.body.map((day: { available: boolean }) => day.available)).toEqual([true, true, true]);
      await expect(bookStay(listingId, { daysAhead: 10, nights: 3, signed: otherTraveller })).resolves.toEqual(
        expect.any(String),
      );
    });
  });
});
