import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Application, createApplication } from '../app';
import { newTestDatabase, TestDatabase } from '../test-database';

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

/** The house rules of a listing nobody has declared them for. */
const UNDECLARED_HOUSE_RULES = {
  pets: false,
  smoking: false,
  events: false,
  checkInFrom: '15:00',
  checkOutBefore: '11:00',
};

const RULES = { pets: true, smoking: false, events: true, checkInFrom: '16:30', checkOutBefore: '10:00' };

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const EVERY_DAY = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const DAY_MS = 86_400_000;

/** The date `days` days from today, as `YYYY-MM-DD`, in UTC: the day the server counts from. */
function daysFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

/** The weekday a date falls on, as the listing names it. */
const weekdayOf = (date: string): string => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];

/** Every weekday but the one given: a listing that takes stays on the other six. */
const allDaysExcept = (date: string): string[] => EVERY_DAY.filter(day => day !== weekdayOf(date));

/** Receives the notices the application sends the notification service, and answers each one. */
class Receiver {
  readonly notices: { bookingId: string }[] = [];
  url = '';
  private readonly server: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      this.notices.push(JSON.parse(raw));
      response.writeHead(204).end();
    });
  });

  async listen(): Promise<void> {
    await new Promise<void>(resolve => this.server.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/notify`;
  }

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>(resolve => this.server.close(() => resolve()));
  }
}

/** Waits until `check` holds, or fails the test after a few seconds. */
async function waitUntil(check: () => boolean): Promise<void> {
  const until = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > until) {
      throw new Error('the condition did not hold in time');
    }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

describe('changing the dates of a booking', () => {
  let testDatabase: TestDatabase;
  let app: Application | undefined;
  let running: Application[] = [];
  let receiver: Receiver;

  beforeEach(async () => {
    testDatabase = await newTestDatabase();
    receiver = new Receiver();
    await receiver.listen();
  });

  afterEach(async () => {
    for (const started of running) {
      await started.stop();
    }
    running = [];
    app = undefined;
    await receiver.close();
    await testDatabase.drop();
  });

  /** Starts an application on the shared file, sending its notices to the receiver. */
  async function start(): Promise<Application> {
    const started = await createApplication({ databaseUrl: testDatabase.url, notifyUrl: receiver.url });
    await started.start(0);
    running.push(started);
    app ??= started;
    return started;
  }

  async function request(
    method: string,
    path: string,
    { body, token }: { body?: unknown; token?: string } = {},
    at: Application = app!,
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${at.address}/${at.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  /** Signs up an account with these roles and returns a token for it. */
  async function accountWith(email: string, roles: string[]): Promise<string> {
    const signedUp = await request('POST', '/accounts', {
      body: { email, password: 'correct horse', roles },
    });
    expect(signedUp.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }

  // Each call signs up a new account, so a test may ask for as many as it needs.
  let accountCount = 0;
  const host = () => accountWith(`host${++accountCount}@example.com`, ['host']);
  const traveller = () => accountWith(`trav${++accountCount}@example.com`, ['traveller']);

  /** Creates a listing for `token`, publishes it, and returns its id. */
  async function publishedListing(token: string, touristTax = 0): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    expect(
      (await request('PUT', `/listings/${id}/tourist-tax`, { token, body: { perGuestPerNight: touristTax } })).status,
    ).toBe(200);
    return id;
  }

  /** The body of a stay of `nights` nights starting `startsIn` days from today. */
  const stayBody = (listingId: string, { startsIn = 10, nights = 3, guests = 2 } = {}) => ({
    listingId,
    checkIn: daysFromToday(startsIn),
    checkOut: daysFromToday(startsIn + nights),
    guests,
  });

  /** The dates of a change: a stay of `nights` nights starting `startsIn` days from today. */
  const dates = (startsIn: number, nights = 2) => ({
    checkIn: daysFromToday(startsIn),
    checkOut: daysFromToday(startsIn + nights),
  });

  /** Books a stay for `token` and returns the booking's id. */
  async function bookedStay(token: string, listingId: string, options?: { startsIn?: number; nights?: number }) {
    const asked = await request('POST', '/quotes', { token, body: stayBody(listingId, options) });
    expect(asked.status).toBe(201);
    const booked = await request('POST', '/bookings', { token, body: { quoteId: asked.body.id } });
    expect(booked.status).toBe(201);
    return booked.body.id as string;
  }

  /**
   * A published listing with a traveller who has a confirmed stay on it: 3 nights, 2 guests, starting 10 days from
   * today, so its nights are 10, 11 and 12 days from today.
   */
  async function confirmedBooking(touristTax = 0) {
    const hostToken = await host();
    const listing = await publishedListing(hostToken, touristTax);
    const guest = await traveller();
    const id = await bookedStay(guest, listing);
    return { hostToken, listing, guest, id };
  }

  const changeDates = (token: string | undefined, id: string, body: unknown) =>
    request('POST', `/bookings/${id}/change-dates`, { token, body });
  const readBooking = (token: string, id: string) => request('GET', `/bookings/${id}`, { token });
  const historyOf = async (token: string, id: string) =>
    (await request('GET', `/bookings/${id}/history`, { token })).body;

  /** Whether a quote for the stay is given: a night another booking holds, or the host blocked, is refused. */
  async function quoteGiven(token: string, listingId: string, options: { startsIn: number; nights: number }) {
    return (await request('POST', '/quotes', { token, body: stayBody(listingId, options) })).status;
  }

  describe('moving a confirmed booking', () => {
    it('moves the stay at once, answering the booking with the new dates, lines and total', async () => {
      await start();
      const { guest, id } = await confirmedBooking(500);

      const reply = await changeDates(guest, id, dates(20, 2));

      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({
        id,
        status: 'confirmed',
        checkIn: daysFromToday(20),
        checkOut: daysFromToday(22),
        guests: 2,
        lines: [
          { label: 'Nights', for: 'host', amount: 24000 },
          { label: 'Cleaning fee', for: 'host', amount: 2500 },
          { label: 'Tourist tax', for: 'external', amount: 2000 },
          { label: 'Platform share', for: 'platform', amount: 0 },
        ],
        total: 28500,
      });
      expect((await readBooking(guest, id)).body).toEqual(reply.body);
    });

    it('prices the new stay as a quote for those dates would, at the listing’s terms of today', async () => {
      await start();
      const { hostToken, listing, guest, id } = await confirmedBooking(500);
      // The host prices the night of day 20 apart from the nightly price, and the cleaning fee changes.
      expect(
        (
          await request('POST', `/listings/${listing}/seasonal-prices`, {
            token: hostToken,
            body: { from: daysFromToday(20), to: daysFromToday(21), nightlyPrice: 15000 },
          })
        ).status,
      ).toBe(200);
      const asked = await request('POST', '/quotes', {
        token: guest,
        body: stayBody(listing, { startsIn: 20, nights: 2 }),
      });
      expect(asked.status).toBe(201);
      const quote = (await request('GET', `/quotes/${asked.body.id}`, { token: guest })).body;

      const reply = await changeDates(guest, id, dates(20, 2));

      expect(reply.status).toBe(200);
      expect(reply.body.lines).toEqual(quote.lines);
      expect(reply.body.total).toBe(quote.total);
      expect(reply.body.lines[0]).toEqual({ label: 'Nights', for: 'host', amount: 27000 });
    });

    it('keeps the cancellation policy and the house rules the booking was made with, though the listing has changed', async () => {
      await start();
      const { hostToken, listing, guest, id } = await confirmedBooking();
      expect(
        (
          await request('PUT', `/listings/${listing}`, {
            token: hostToken,
            body: { ...DESCRIPTION, cancellationPolicy: 'strict' },
          })
        ).status,
      ).toBe(200);
      expect((await request('PUT', `/listings/${listing}/house-rules`, { token: hostToken, body: RULES })).status).toBe(
        200,
      );

      const reply = await changeDates(guest, id, dates(20, 2));

      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({ cancellationPolicy: 'moderate', houseRules: UNDECLARED_HOUSE_RULES });
      const listed = await request('GET', `/listings/${listing}`, { token: hostToken });
      expect(listed.body).toMatchObject({ cancellationPolicy: 'strict', houseRules: RULES });
    });

    it('keeps the nights it already holds, so a stay that overlaps its old one is accepted', async () => {
      await start();
      const { listing, guest, id } = await confirmedBooking();

      // The old nights are 10, 11 and 12 days from today; the new ones are 11, 12 and 13.
      expect((await changeDates(guest, id, dates(11, 3))).status).toBe(200);
      // And moving onto exactly the same dates is accepted too.
      expect((await changeDates(guest, id, dates(11, 3))).status).toBe(200);

      expect(await quoteGiven(guest, listing, { startsIn: 13, nights: 1 })).toBe(409);
      expect(await quoteGiven(guest, listing, { startsIn: 10, nights: 1 })).toBe(201);
    });

    it('frees the nights it does not keep, for other travellers to book', async () => {
      await start();
      const { listing, guest, id } = await confirmedBooking();

      expect((await changeDates(guest, id, dates(20, 2))).status).toBe(200);

      const other = await traveller();
      expect(await quoteGiven(other, listing, { startsIn: 10, nights: 3 })).toBe(201);
      expect(await quoteGiven(other, listing, { startsIn: 20, nights: 1 })).toBe(409);
    });

    it('confirms exactly one of two travellers moving their stays onto the same nights at once', async () => {
      await start();
      const hostToken = await host();
      const listing = await publishedListing(hostToken);
      const first = await traveller();
      const second = await traveller();
      const firstId = await bookedStay(first, listing, { startsIn: 10, nights: 2 });
      const secondId = await bookedStay(second, listing, { startsIn: 14, nights: 2 });

      const moved = await Promise.all([
        changeDates(first, firstId, dates(30, 2)),
        changeDates(second, secondId, dates(30, 2)),
      ]);

      expect(moved.map(reply => reply.status).sort()).toEqual([200, 409]);
    });
  });

  describe('the nights of a booking', () => {
    it('shows the nights of its quote, each at the price the quote gave it', async () => {
      await start();
      const { guest, id } = await confirmedBooking();
      const read = await readBooking(guest, id);
      expect(read.body.nightlyPrices).toEqual([
        { date: daysFromToday(10), price: 12000 },
        { date: daysFromToday(11), price: 12000 },
        { date: daysFromToday(12), price: 12000 },
      ]);
    });

    it('shows the nights of the new stay after a change of dates, and they add up to its nights line', async () => {
      await start();
      const { guest, id } = await confirmedBooking(300);
      const changed = await changeDates(guest, id, dates(20, 2));
      expect(changed.status).toBe(200);
      expect(changed.body.nightlyPrices).toEqual([
        { date: daysFromToday(20), price: 12000 },
        { date: daysFromToday(21), price: 12000 },
      ]);
      const nightsLine = changed.body.lines.find((line: { label: string }) => line.label === 'Nights');
      const sum = changed.body.nightlyPrices.reduce(
        (total: number, night: { price: number }) => total + night.price,
        0,
      );
      expect(sum).toBe(nightsLine.amount);
      expect((await readBooking(guest, id)).body.nightlyPrices).toEqual(changed.body.nightlyPrices);
    });

    it('prices the nights of the new stay at the season that prices them', async () => {
      await start();
      const hostToken = await host();
      const listing = await publishedListing(hostToken);
      const guest = await traveller();
      const id = await bookedStay(guest, listing);
      expect(
        (
          await request('POST', `/listings/${listing}/seasonal-prices`, {
            token: hostToken,
            body: { from: daysFromToday(21), to: daysFromToday(22), nightlyPrice: 20000 },
          })
        ).status,
      ).toBe(200);
      const changed = await changeDates(guest, id, dates(20, 3));
      expect(changed.status).toBe(200);
      expect(changed.body.nightlyPrices).toEqual([
        { date: daysFromToday(20), price: 12000 },
        { date: daysFromToday(21), price: 20000 },
        { date: daysFromToday(22), price: 12000 },
      ]);
    });
  });

  describe('what it refuses', () => {
    it('refuses nights another booking holds, with 409, and leaves the booking as it was', async () => {
      await start();
      const { listing, guest, id } = await confirmedBooking();
      await bookedStay(await traveller(), listing, { startsIn: 20, nights: 2 });
      const before = (await readBooking(guest, id)).body;

      // The new nights are 19, 20 and 21: 20 is someone else's.
      expect((await changeDates(guest, id, dates(19, 3))).status).toBe(409);
      expect((await readBooking(guest, id)).body).toEqual(before);
    });

    it('refuses nights the host has blocked, with 409', async () => {
      await start();
      const { hostToken, listing, guest, id } = await confirmedBooking();
      expect(
        (
          await request('POST', `/listings/${listing}/block`, {
            token: hostToken,
            body: { from: daysFromToday(22), to: daysFromToday(23) },
          })
        ).status,
      ).toBe(200);

      expect((await changeDates(guest, id, dates(20, 3))).status).toBe(409);
    });

    it('refuses a stay of a length the listing does not take, with 422, as a quote does', async () => {
      await start();
      const { hostToken, listing, guest, id } = await confirmedBooking();
      const limits = (minNights: number, maxNights: number) =>
        request('PUT', `/listings/${listing}/stay-limits`, { token: hostToken, body: { minNights, maxNights } });
      expect((await limits(1, 5)).status).toBe(200);

      expect((await changeDates(guest, id, dates(20, 6))).status).toBe(422);
      expect((await changeDates(guest, id, dates(20, 5))).status).toBe(200);
      expect((await limits(2, 5)).status).toBe(200);
      expect((await changeDates(guest, id, dates(20, 1))).status).toBe(422);
    });

    it('refuses a stay outside the listing’s booking window, with 422', async () => {
      await start();
      const { hostToken, listing, guest, id } = await confirmedBooking();
      expect(
        (
          await request('PUT', `/listings/${listing}/booking-window`, {
            token: hostToken,
            body: { minNoticeDays: 2, maxAdvanceDays: 30 },
          })
        ).status,
      ).toBe(200);

      expect((await changeDates(guest, id, dates(1, 2))).status).toBe(422);
      expect((await changeDates(guest, id, dates(60, 2))).status).toBe(422);
      expect((await changeDates(guest, id, dates(5, 2))).status).toBe(200);
    });

    it('refuses a check-in or check-out day the listing does not take, with 422', async () => {
      await start();
      const { hostToken, listing, guest, id } = await confirmedBooking();
      const arrivalDays = (checkInDays: string[], checkOutDays: string[]) =>
        request('PUT', `/listings/${listing}/arrival-days`, { token: hostToken, body: { checkInDays, checkOutDays } });
      const target = dates(20, 2);

      expect((await arrivalDays(allDaysExcept(target.checkIn), EVERY_DAY)).status).toBe(200);
      expect((await changeDates(guest, id, target)).status).toBe(422);

      expect((await arrivalDays(EVERY_DAY, allDaysExcept(target.checkOut))).status).toBe(200);
      expect((await changeDates(guest, id, target)).status).toBe(422);
    });

    it('refuses a stay the listing no longer takes for the booking’s guests, with 422', async () => {
      await start();
      const { hostToken, listing, guest, id } = await confirmedBooking();
      expect(
        (await request('PUT', `/listings/${listing}`, { token: hostToken, body: { ...DESCRIPTION, capacity: 1 } }))
          .status,
      ).toBe(200);

      expect((await changeDates(guest, id, dates(20, 2))).status).toBe(422);
    });

    it('refuses a listing that is no longer published, with 409', async () => {
      await start();
      const { hostToken, listing, guest, id } = await confirmedBooking();
      expect((await request('POST', `/listings/${listing}/suspend`, { token: hostToken })).status).toBe(200);

      expect((await changeDates(guest, id, dates(20, 2))).status).toBe(409);
    });

    it('refuses dates that are missing, not real, or not a stay, as a quote does', async () => {
      await start();
      const { guest, id } = await confirmedBooking();

      expect((await changeDates(guest, id, undefined)).status).toBe(400);
      expect((await changeDates(guest, id, { checkOut: daysFromToday(20) })).status).toBe(400);
      expect((await changeDates(guest, id, { checkIn: daysFromToday(20), checkOut: 7 })).status).toBe(400);
      expect((await changeDates(guest, id, { checkIn: 'tomorrow', checkOut: daysFromToday(22) })).status).toBe(422);
      expect((await changeDates(guest, id, { checkIn: '2027-02-29', checkOut: daysFromToday(22) })).status).toBe(422);
      expect((await changeDates(guest, id, dates(20, 0))).status).toBe(422);
      expect((await changeDates(guest, id, dates(-1, 2))).status).toBe(422);
    });

    it('refuses a booking that is not confirmed, with 409', async () => {
      await start();
      const hostToken = await host();
      const requested = await publishedListing(hostToken);
      expect(
        (await request('PUT', `/listings/${requested}/booking-mode`, { token: hostToken, body: { mode: 'request' } }))
          .status,
      ).toBe(200);
      const guest = await traveller();
      const waiting = await bookedStay(guest, requested);
      expect((await readBooking(guest, waiting)).body.status).toBe('requested');
      expect((await changeDates(guest, waiting, dates(20, 2))).status).toBe(409);

      const instant = await publishedListing(hostToken);
      const cancelled = await bookedStay(guest, instant);
      expect((await request('POST', `/bookings/${cancelled}/cancel`, { token: guest })).status).toBe(200);
      expect((await changeDates(guest, cancelled, dates(20, 2))).status).toBe(409);
    });

    it('refuses the host with 403, anyone else with 404, a booking that does not exist with 404, and no sign-in with 401', async () => {
      await start();
      const { hostToken, guest, id } = await confirmedBooking();
      const before = (await readBooking(guest, id)).body;

      expect((await changeDates(hostToken, id, dates(20, 2))).status).toBe(403);
      expect((await changeDates(await traveller(), id, dates(20, 2))).status).toBe(404);
      expect((await changeDates(guest, '00000000-0000-0000-0000-000000000000', dates(20, 2))).status).toBe(404);
      expect((await changeDates(undefined, id, dates(20, 2))).status).toBe(401);

      expect((await readBooking(guest, id)).body).toEqual(before);
    });
  });

  describe('the history and the host', () => {
    it('adds a changed step made by the traveller, after the confirmed step, and adds none for a refused change', async () => {
      await start();
      const { listing, guest, id } = await confirmedBooking();
      const travellerId = (await readBooking(guest, id)).body.travellerId as string;

      expect((await changeDates(guest, id, dates(20, 2))).status).toBe(200);
      expect((await changeDates(guest, id, dates(20, 2))).status).toBe(200);
      await bookedStay(await traveller(), listing, { startsIn: 30, nights: 1 });
      expect((await changeDates(guest, id, dates(30, 1))).status).toBe(409);

      expect(await historyOf(guest, id)).toEqual([
        { status: 'confirmed', by: null, at: expect.any(String) },
        { status: 'changed', by: travellerId, at: expect.any(String) },
        { status: 'changed', by: travellerId, at: expect.any(String) },
      ]);
    });

    it('does not notify the host again: the booking is the same booking', async () => {
      await start();
      const { guest, id } = await confirmedBooking();
      await waitUntil(() => receiver.notices.length === 1);

      expect((await changeDates(guest, id, dates(20, 2))).status).toBe(200);
      // A notice that were sent would be sent at once; a short wait lets one arrive.
      await new Promise(resolve => setTimeout(resolve, 300));

      expect(receiver.notices.map(notice => notice.bookingId)).toEqual([id]);
    });

    it('keeps the new dates for the next server started on the same file', async () => {
      await start();
      const { guest, id } = await confirmedBooking();
      expect((await changeDates(guest, id, dates(20, 2))).status).toBe(200);

      const next = await start();
      const read = await request('GET', `/bookings/${id}`, { token: guest }, next);
      expect(read.body).toMatchObject({ checkIn: daysFromToday(20), checkOut: daysFromToday(22), total: 26500 });
    });
  });
});
