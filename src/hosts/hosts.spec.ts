import { testDatabaseUrl } from '../testing/test-database';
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
const day = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

describe('the host dashboard', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;
  let otherTraveller: Signed;

  async function setUp(options: { bookingRequestTtlSeconds?: number } = {}): Promise<void> {
    app = await createApplication({ databaseUrl: await testDatabaseUrl(), ...options });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
    otherTraveller = await signIn('someone@example.com', ['traveller']);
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

  /** A listing of `signed`'s, published, in `mode` (instant unless asked otherwise). */
  async function publishedListing(mode: 'instant' | 'request' = 'instant', signed: Signed = host): Promise<string> {
    const id = (await send('POST', '/listings', description, signed.token)).body.id;
    if (mode === 'request') {
      await send('PUT', `/listings/${id}/booking-mode`, { mode }, signed.token);
    }
    await send('POST', `/listings/${id}/publish`, undefined, signed.token);
    return id;
  }

  /** The traveller books the stay from `checkIn` up to `checkOut`, and the id of the booking is answered. */
  async function book(
    listingId: string,
    checkIn: string,
    checkOut: string,
    signed: Signed = traveller,
  ): Promise<string> {
    const quote = await send('POST', '/quotes', { listingId, checkIn, checkOut, guests: 1 }, signed.token);
    expect(quote.status).toBe(201);
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, signed.token);
    expect(booked.status).toBe(201);
    return booked.body.id;
  }

  const bookingsOf = (from: string, to: string, signed: Signed = host) =>
    send('GET', `/hosts/me/bookings?from=${from}&to=${to}`, undefined, signed.token);
  const occupancyOf = (from: string, to: string, signed: Signed = host) =>
    send('GET', `/hosts/me/occupancy?from=${from}&to=${to}`, undefined, signed.token);
  const idsOf = (reply: Reply): string[] => reply.body.map((booking: { id: string }) => booking.id);

  beforeEach(async () => {
    await setUp();
  });

  afterEach(async () => {
    await app.stop();
  });

  describe('bookings across listings', () => {
    it('lists the requested and confirmed bookings of all the host’s listings, in check-in order', async () => {
      const instant = await publishedListing('instant');
      const requests = await publishedListing('request');
      const confirmed = await book(instant, day(40), day(43));
      const requested = await book(requests, day(30), day(32));

      const listed = await bookingsOf(day(0), day(60));
      expect(listed.status).toBe(200);
      expect(idsOf(listed)).toEqual([requested, confirmed]);
      expect(listed.body.map((booking: { status: string }) => booking.status)).toEqual(['requested', 'confirmed']);
    });

    it('leaves out a declined and a cancelled booking, whose nights are free', async () => {
      const listingId = await publishedListing('request');
      const declined = await book(listingId, day(30), day(32));
      await send('POST', `/bookings/${declined}/decline`, undefined, host.token);
      const kept = await book(listingId, day(35), day(37));
      const instant = await publishedListing('instant');
      const cancelled = await book(instant, day(40), day(42));
      await send('POST', `/bookings/${cancelled}/cancel`, undefined, host.token);

      expect(idsOf(await bookingsOf(day(0), day(60)))).toEqual([kept]);
    });

    it('includes a stay that shares a night with the range, and leaves out one that only meets its ends', async () => {
      const listingId = await publishedListing();
      const otherListingId = await publishedListing();
      const checkingOutOnFrom = await book(listingId, day(15), day(20));
      const startsBeforeFrom = await book(otherListingId, day(18), day(22));
      const insideRange = await book(listingId, day(25), day(27));
      const checkingInOnTo = await book(listingId, day(30), day(33));

      const listed = await bookingsOf(day(20), day(30));
      expect(idsOf(listed)).toEqual([startsBeforeFrom, insideRange]);
      expect(idsOf(listed)).not.toContain(checkingOutOnFrom);
      expect(idsOf(listed)).not.toContain(checkingInOnTo);
    });

    it('orders the bookings by check-in, then by listing id, then by booking id', async () => {
      const first = await publishedListing();
      const second = await publishedListing();
      const earlier = await book(first, day(35), day(36));
      const onTheSameDayA = await book(first, day(40), day(41));
      const onTheSameDayB = await book(second, day(40), day(41));
      const sameDay = [
        { listingId: first, id: onTheSameDayA },
        { listingId: second, id: onTheSameDayB },
      ].sort((a, b) => byId(a.listingId, b.listingId) || byId(a.id, b.id));

      expect(idsOf(await bookingsOf(day(0), day(60)))).toEqual([earlier, ...sameDay.map(entry => entry.id)]);
    });

    it('shows each booking as its host reads it, with the traveller’s contact once the stay is confirmed', async () => {
      const instant = await publishedListing('instant');
      const requests = await publishedListing('request');
      const confirmed = await book(instant, day(40), day(43));
      const requested = await book(requests, day(30), day(32));

      const listed = (await bookingsOf(day(0), day(60))).body;
      const readAs = async (id: string) => (await send('GET', `/bookings/${id}`, undefined, host.token)).body;
      expect(listed.find((booking: { id: string }) => booking.id === confirmed)).toEqual(await readAs(confirmed));
      expect(listed.find((booking: { id: string }) => booking.id === requested)).toEqual(await readAs(requested));
      expect(listed[1].contact).toEqual({ email: 'traveller@example.com' });
      expect(listed[0].contact).toBeUndefined();
    });

    it('lists only the bookings of the host’s own listings', async () => {
      const mine = await publishedListing('instant');
      const theirs = await publishedListing('instant', otherHost);
      await book(mine, day(40), day(42));
      await book(theirs, day(40), day(42), otherTraveller);

      const ofOtherHost = await bookingsOf(day(0), day(60), otherHost);
      expect(ofOtherHost.body.map((booking: { listingId: string }) => booking.listingId)).toEqual([theirs]);
      const ofHost = await bookingsOf(day(0), day(60));
      expect(ofHost.body.map((booking: { listingId: string }) => booking.listingId)).toEqual([mine]);
    });

    it('answers an empty list when no booking shares a night with the range', async () => {
      const listingId = await publishedListing();
      await book(listingId, day(40), day(42));

      expect((await bookingsOf(day(0), day(10))).body).toEqual([]);
    });

    it('refuses a traveller with 403, and a request that is not signed in with 401', async () => {
      expect((await bookingsOf(day(0), day(10), traveller)).status).toBe(403);
      expect((await send('GET', `/hosts/me/bookings?from=${day(0)}&to=${day(10)}`)).status).toBe(401);
    });

    it('refuses a range that is not right: 400 when a date is missing, 422 when there is no night', async () => {
      expect((await send('GET', `/hosts/me/bookings?from=${day(0)}`, undefined, host.token)).status).toBe(400);
      expect((await bookingsOf(day(10), day(10))).status).toBe(422);
      expect((await bookingsOf(day(10), day(5))).status).toBe(422);
      expect((await bookingsOf('2026-02-30', day(5))).status).toBe(422);
    });
  });

  describe('bookings across listings, with a request that has expired', () => {
    it('leaves out an expired request, whose nights are free', async () => {
      await app.stop();
      await setUp({ bookingRequestTtlSeconds: 1 });
      const listingId = await publishedListing('request');
      const expired = await book(listingId, day(30), day(32));
      const instant = await publishedListing('instant');
      const kept = await book(instant, day(35), day(37));

      await new Promise(resolve => setTimeout(resolve, 1100));
      expect(idsOf(await bookingsOf(day(0), day(60)))).toEqual([kept]);
      expect(idsOf(await bookingsOf(day(0), day(60)))).not.toContain(expired);
    });
  });

  describe('occupancy', () => {
    it('lists every listing the host hosts, whatever its status, by id, and no other host’s listing', async () => {
      const draft = (await send('POST', '/listings', description, host.token)).body.id;
      const published = await publishedListing();
      const suspended = await publishedListing();
      await send('POST', `/listings/${suspended}/suspend`, undefined, host.token);
      const archived = (await send('POST', '/listings', description, host.token)).body.id;
      await send('POST', `/listings/${archived}/archive`, undefined, host.token);
      await publishedListing('instant', otherHost);

      const listed = await occupancyOf(day(10), day(20));
      expect(listed.status).toBe(200);
      expect(listed.body.map((row: { listingId: string }) => row.listingId)).toEqual(
        [draft, published, suspended, archived].sort(byId),
      );
      expect(listed.body.every((row: { occupancy: number }) => row.occupancy === 0)).toBe(true);
    });

    it('counts the nights of the range that are not blocked as available', async () => {
      const listingId = await publishedListing();
      await send('POST', `/listings/${listingId}/block`, { from: day(12), to: day(14) }, host.token);

      const [row] = (await occupancyOf(day(10), day(20))).body;
      expect(row).toEqual({ listingId, availableNights: 8, bookedNights: 0, occupancy: 0 });
    });

    it('counts only the confirmed bookings, and only the nights of the range they take', async () => {
      const instant = await publishedListing('instant');
      const requests = await publishedListing('request');
      await book(instant, day(8), day(12));
      const cancelled = await book(instant, day(15), day(17));
      await send('POST', `/bookings/${cancelled}/cancel`, undefined, host.token);
      await book(requests, day(12), day(14));

      const listed = (await occupancyOf(day(10), day(20))).body;
      const rowOf = (listingId: string) => listed.find((row: { listingId: string }) => row.listingId === listingId);
      expect(rowOf(instant)).toEqual({ listingId: instant, availableNights: 10, bookedNights: 2, occupancy: 20 });
      expect(rowOf(requests)).toEqual({ listingId: requests, availableNights: 10, bookedNights: 0, occupancy: 0 });
    });

    it('rounds the occupancy down to a whole percentage', async () => {
      const oneNight = await publishedListing();
      await book(oneNight, day(10), day(11));
      const twoNights = await publishedListing();
      await book(twoNights, day(10), day(12));

      const listed = (await occupancyOf(day(10), day(13))).body;
      const rowOf = (listingId: string) => listed.find((row: { listingId: string }) => row.listingId === listingId);
      expect(rowOf(oneNight)).toEqual({ listingId: oneNight, availableNights: 3, bookedNights: 1, occupancy: 33 });
      expect(rowOf(twoNights)).toEqual({ listingId: twoNights, availableNights: 3, bookedNights: 2, occupancy: 66 });
    });

    it('takes a blocked night out of the available nights, and so out of the booked ones', async () => {
      const listingId = await publishedListing();
      await send('POST', `/listings/${listingId}/block`, { from: day(10), to: day(11) }, host.token);
      await book(listingId, day(11), day(13));

      const [row] = (await occupancyOf(day(10), day(14))).body;
      expect(row).toEqual({ listingId, availableNights: 3, bookedNights: 2, occupancy: 66 });
    });

    it('is 0 when every night of the range is blocked, and not a division by zero', async () => {
      const listingId = await publishedListing();
      await send('POST', `/listings/${listingId}/block`, { from: day(10), to: day(13) }, host.token);

      const [row] = (await occupancyOf(day(10), day(13))).body;
      expect(row).toEqual({ listingId, availableNights: 0, bookedNights: 0, occupancy: 0 });
    });

    it('counts a booking only for the nights of the range it takes', async () => {
      const listingId = await publishedListing();
      await book(listingId, day(30), day(33));

      const [row] = (await occupancyOf(day(10), day(13))).body;
      expect(row).toEqual({ listingId, availableNights: 3, bookedNights: 0, occupancy: 0 });
    });

    it('answers an empty list when the host has no listings', async () => {
      expect((await occupancyOf(day(10), day(13))).body).toEqual([]);
    });

    it('refuses a traveller with 403, a request that is not signed in with 401, and a range that is not right', async () => {
      expect((await occupancyOf(day(10), day(13), traveller)).status).toBe(403);
      expect((await send('GET', `/hosts/me/occupancy?from=${day(10)}&to=${day(13)}`)).status).toBe(401);
      expect((await send('GET', `/hosts/me/occupancy?to=${day(13)}`, undefined, host.token)).status).toBe(400);
      expect((await occupancyOf(day(13), day(10))).status).toBe(422);
    });
  });
});
