import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

const DAY_MS = 86_400_000;

/** The date `days` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
function daysFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Compares bookings the way the dashboard orders them: check-in, then listing id, then booking id. */
function byCheckInListingBooking(
  a: { checkIn: string; listingId: string; id: string },
  b: { checkIn: string; listingId: string; id: string },
): number {
  for (const [x, y] of [
    [a.checkIn, b.checkIn],
    [a.listingId, b.listingId],
    [a.id, b.id],
  ] as const) {
    if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

describe("a host's dashboard", () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;
  let running: Application[] = [];

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-dashboard-'));
    databasePath = join(folder, 'openstay.db');
  });

  afterEach(async () => {
    for (const started of running) {
      await started.stop();
    }
    running = [];
    app = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  /** Starts an application on the shared file. The first one started is the one the tests call by default. */
  async function start(options: { bookingRequestTtlSeconds?: number } = {}): Promise<Application> {
    const started = await createApplication({ databasePath, ...options });
    await started.start(0);
    running.push(started);
    app ??= started;
    return started;
  }

  async function request(
    method: string,
    path: string,
    { body, token }: { body?: unknown; token?: string } = {},
  ): Promise<Reply> {
    const sent: Record<string, string> = {};
    if (body !== undefined) {
      sent['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      sent.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers: sent,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  // Each call signs up a new account, so a test may ask for as many as it needs.
  let accountCount = 0;

  /** Signs up an account with these roles and returns a token and the email it signed up with. */
  async function accountWith(roles: string[]): Promise<{ token: string; email: string }> {
    const email = `user${++accountCount}@example.com`;
    const signedUp = await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } });
    expect(signedUp.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return { token: signedIn.body.token as string, email };
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  /** Creates a listing for `token` and returns its id. It is a draft unless `publish` is set. */
  async function listingFor(token: string, { publish = true, requests = false } = {}): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    if (publish) {
      expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    }
    if (requests) {
      expect((await request('PUT', `/listings/${id}/booking-mode`, { token, body: { mode: 'request' } })).status).toBe(
        200,
      );
    }
    return id;
  }

  /** Asks for a quote for the nights from `checkIn` to `checkOut` (`YYYY-MM-DD`) and books it. Returns the booking id. */
  async function bookStay(token: string, listingId: string, checkIn: string, checkOut: string): Promise<string> {
    const quoted = await request('POST', '/quotes', {
      token,
      body: { listingId, checkIn, checkOut, guests: 2 },
    });
    expect(quoted.status).toBe(201);
    const booked = await request('POST', '/bookings', { token, body: { quoteId: quoted.body.id } });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  /** Books the nights from day `from` up to day `to`, counted from today. */
  const bookDays = (token: string, listingId: string, from: number, to: number) =>
    bookStay(token, listingId, daysFromToday(from), daysFromToday(to));

  /** The dashboard's bookings for the range of days from `from` up to day `to`, counted from today. */
  const bookingsFor = (token: string | undefined, from: number, to: number) =>
    request('GET', `/hosts/me/bookings?from=${daysFromToday(from)}&to=${daysFromToday(to)}`, { token });

  /** The dashboard's occupancy for the range of days from `from` up to day `to`, counted from today. */
  const occupancyFor = (token: string | undefined, from: number, to: number) =>
    request('GET', `/hosts/me/occupancy?from=${daysFromToday(from)}&to=${daysFromToday(to)}`, { token });

  describe('bookings across listings', () => {
    it('lists the requested and confirmed bookings sharing a night with the range, by check-in, listing and booking', async () => {
      await start();
      const hostAccount = await host();
      const first = await listingFor(hostAccount.token);
      const second = await listingFor(hostAccount.token);
      const guest = await traveller();

      const later = await bookDays(guest.token, first, 13, 15);
      const sameDay = await bookDays(guest.token, second, 13, 14);
      const earlier = await bookDays(guest.token, first, 10, 12);

      const reply = await bookingsFor(hostAccount.token, 11, 14);
      expect(reply.status).toBe(200);
      const expected = [
        { id: earlier, listingId: first, checkIn: daysFromToday(10) },
        { id: sameDay, listingId: second, checkIn: daysFromToday(13) },
        { id: later, listingId: first, checkIn: daysFromToday(13) },
      ].sort(byCheckInListingBooking);
      expect(reply.body.map((booking: { id: string }) => booking.id)).toEqual(expected.map(b => b.id));
    });

    it('answers each booking as a booking reads, with the traveller as its contact once confirmed', async () => {
      await start();
      const hostAccount = await host();
      const listing = await listingFor(hostAccount.token);
      const guest = await traveller();
      const id = await bookDays(guest.token, listing, 10, 12);

      const reply = await bookingsFor(hostAccount.token, 10, 12);
      const read = (await request('GET', `/bookings/${id}`, { token: hostAccount.token })).body;
      expect(reply.body).toEqual([read]);
      expect(reply.body[0]).toMatchObject({
        id,
        listingId: listing,
        status: 'confirmed',
        checkIn: daysFromToday(10),
        checkOut: daysFromToday(12),
        guests: 2,
        contact: { email: guest.email },
      });
    });

    it('leaves out a stay that only touches the range at its ends, and takes one that reaches into it', async () => {
      await start();
      const hostAccount = await host();
      const listing = await listingFor(hostAccount.token);
      const guest = await traveller();
      // The range is the nights of days 12, 13 and 14.
      const endingAtStart = await bookDays(guest.token, listing, 10, 12);
      const startingAtEnd = await bookDays(guest.token, listing, 15, 17);
      // On another listing, so that it does not clash with the stay ending at day 12.
      const elsewhere = await listingFor(hostAccount.token);
      const crossingStart = await bookDays(guest.token, elsewhere, 9, 13);
      const inside = await bookDays(guest.token, listing, 13, 14);

      const ids = (await bookingsFor(hostAccount.token, 12, 15)).body.map((booking: { id: string }) => booking.id);
      expect(ids).toContain(crossingStart);
      expect(ids).toContain(inside);
      expect(ids).not.toContain(endingAtStart);
      expect(ids).not.toContain(startingAtEnd);
      expect(ids).toHaveLength(2);
    });

    it('leaves out the bookings of listings another host hosts', async () => {
      await start();
      const mine = await host();
      const theirs = await host();
      const myListing = await listingFor(mine.token);
      const theirListing = await listingFor(theirs.token);
      const guest = await traveller();
      await bookDays(guest.token, myListing, 10, 11);
      const theirBooking = await bookDays(guest.token, theirListing, 10, 11);

      const reply = await bookingsFor(mine.token, 9, 12);
      expect(reply.body.map((booking: { listingId: string }) => booking.listingId)).toEqual([myListing]);
      expect(reply.body.map((booking: { id: string }) => booking.id)).not.toContain(theirBooking);
    });

    it('lists a request waiting for its host, and no longer one that its host declined or the traveller cancelled', async () => {
      await start();
      const hostAccount = await host();
      const listing = await listingFor(hostAccount.token, { requests: true });
      const guest = await traveller();
      const declined = await bookDays(guest.token, listing, 10, 11);
      const waiting = await bookDays(guest.token, listing, 12, 13);
      const accepted = await bookDays(guest.token, listing, 14, 15);
      expect((await request('POST', `/bookings/${declined}/decline`, { token: hostAccount.token })).status).toBe(200);
      expect((await request('POST', `/bookings/${accepted}/accept`, { token: hostAccount.token })).status).toBe(200);
      const cancelled = await bookDays(guest.token, listing, 16, 17);
      expect((await request('POST', `/bookings/${cancelled}/accept`, { token: hostAccount.token })).status).toBe(200);
      expect((await request('POST', `/bookings/${cancelled}/cancel`, { token: guest.token })).status).toBe(200);

      const reply = await bookingsFor(hostAccount.token, 10, 18);
      const listed = reply.body.map((booking: { id: string; status: string }) => [booking.id, booking.status]);
      expect(listed).toEqual([
        [waiting, 'requested'],
        [accepted, 'confirmed'],
      ]);
    });

    it('does not list a request whose time has passed: it reads as expired, so it is left out', async () => {
      await start({ bookingRequestTtlSeconds: 1 });
      const hostAccount = await host();
      const listing = await listingFor(hostAccount.token, { requests: true });
      const guest = await traveller();
      await bookDays(guest.token, listing, 10, 11);

      await new Promise(resolve => setTimeout(resolve, 1100));
      expect((await bookingsFor(hostAccount.token, 9, 12)).body).toEqual([]);
    });

    it('answers an empty list when no booking shares a night with the range', async () => {
      await start();
      const hostAccount = await host();
      await listingFor(hostAccount.token);
      expect((await bookingsFor(hostAccount.token, 10, 12)).body).toEqual([]);
    });

    it('refuses a traveller with 403, a signed-out caller with 401, and a range that is not one with 400', async () => {
      await start();
      const hostAccount = await host();
      const guest = await traveller();
      expect((await bookingsFor(guest.token, 10, 12)).status).toBe(403);
      expect((await bookingsFor(undefined, 10, 12)).status).toBe(401);
      expect(
        (await request('GET', `/hosts/me/bookings?to=${daysFromToday(12)}`, { token: hostAccount.token })).status,
      ).toBe(400);
      expect(
        (
          await request('GET', `/hosts/me/bookings?from=${daysFromToday(12)}&to=${daysFromToday(12)}`, {
            token: hostAccount.token,
          })
        ).status,
      ).toBe(400);
    });
  });

  describe('occupancy', () => {
    it('lists every listing the host hosts, whatever its state, by id, with all its nights available when nothing is booked', async () => {
      await start();
      const hostAccount = await host();
      const drafted = await listingFor(hostAccount.token, { publish: false });
      const published = await listingFor(hostAccount.token);
      const reply = await occupancyFor(hostAccount.token, 10, 15);
      expect(reply.status).toBe(200);
      expect(reply.body).toEqual(
        [drafted, published].sort().map(listingId => ({
          listingId,
          availableNights: 5,
          bookedNights: 0,
          occupancy: 0,
        })),
      );
    });

    it('takes the blocked nights out of the available ones, and counts only the confirmed bookings of the rest', async () => {
      await start();
      const hostAccount = await host();
      const listing = await listingFor(hostAccount.token, { requests: true });
      const guest = await traveller();
      // Five nights, days 20 to 24. Day 21 is blocked by the host.
      expect(
        (
          await request('POST', `/listings/${listing}/block`, {
            token: hostAccount.token,
            body: { from: daysFromToday(21), to: daysFromToday(22) },
          })
        ).status,
      ).toBe(200);
      // Confirmed for nights 22 and 23.
      const confirmed = await bookDays(guest.token, listing, 22, 24);
      expect((await request('POST', `/bookings/${confirmed}/accept`, { token: hostAccount.token })).status).toBe(200);
      // A request waiting for night 24 does not take it.
      await bookDays(guest.token, listing, 24, 25);

      const reply = await occupancyFor(hostAccount.token, 20, 25);
      expect(reply.body).toEqual([{ listingId: listing, availableNights: 4, bookedNights: 2, occupancy: 50 }]);
    });

    it('leaves a cancelled booking out, so its nights are free', async () => {
      await start();
      const hostAccount = await host();
      const listing = await listingFor(hostAccount.token);
      const guest = await traveller();
      const booked = await bookDays(guest.token, listing, 20, 22);
      expect((await request('POST', `/bookings/${booked}/cancel`, { token: guest.token })).status).toBe(200);

      const reply = await occupancyFor(hostAccount.token, 20, 22);
      expect(reply.body).toEqual([{ listingId: listing, availableNights: 2, bookedNights: 0, occupancy: 0 }]);
    });

    it('rounds the occupancy down to a whole percentage', async () => {
      await start();
      const hostAccount = await host();
      const listing = await listingFor(hostAccount.token);
      const guest = await traveller();
      // One of the three nights, days 20 to 22, is booked: a third, 33 per cent.
      await bookDays(guest.token, listing, 20, 21);

      const reply = await occupancyFor(hostAccount.token, 20, 23);
      expect(reply.body).toEqual([{ listingId: listing, availableNights: 3, bookedNights: 1, occupancy: 33 }]);
    });

    it('answers 0 occupancy, not a division by zero, when every night of the range is blocked', async () => {
      await start();
      const hostAccount = await host();
      const listing = await listingFor(hostAccount.token);
      expect(
        (
          await request('POST', `/listings/${listing}/block`, {
            token: hostAccount.token,
            body: { from: daysFromToday(20), to: daysFromToday(23) },
          })
        ).status,
      ).toBe(200);

      const reply = await occupancyFor(hostAccount.token, 20, 23);
      expect(reply.body).toEqual([{ listingId: listing, availableNights: 0, bookedNights: 0, occupancy: 0 }]);
    });

    it('leaves out the listings of other hosts', async () => {
      await start();
      const mine = await host();
      const theirs = await host();
      const myListing = await listingFor(mine.token);
      await listingFor(theirs.token);

      const reply = await occupancyFor(mine.token, 10, 12);
      expect(reply.body.map((row: { listingId: string }) => row.listingId)).toEqual([myListing]);
    });

    it('refuses a traveller with 403, a signed-out caller with 401, and a range that is not one with 400', async () => {
      await start();
      const hostAccount = await host();
      const guest = await traveller();
      expect((await occupancyFor(guest.token, 10, 12)).status).toBe(403);
      expect((await occupancyFor(undefined, 10, 12)).status).toBe(401);
      expect(
        (await request('GET', `/hosts/me/occupancy?from=${daysFromToday(10)}`, { token: hostAccount.token })).status,
      ).toBe(400);
      expect(
        (
          await request('GET', `/hosts/me/occupancy?from=${daysFromToday(10)}&to=${daysFromToday(10)}`, {
            token: hostAccount.token,
          })
        ).status,
      ).toBe(400);
    });
  });
});
