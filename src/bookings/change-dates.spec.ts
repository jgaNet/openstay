import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';
import { DAYS_OF_WEEK, dayOfWeekOf } from '../listings/arrival-days';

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

/** A day of the week other than the one `date` falls on. */
function otherWeekday(date: string): string {
  return DAYS_OF_WEEK.find(day => day !== dayOfWeekOf(date)) as string;
}

/** Sends a request to `on`, the server it is addressed to, and reads its JSON answer. */
async function call(on: Application, method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (token !== undefined) {
    headers.authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${on.address}/${on.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

async function signInAt(on: Application, email: string, roles: string[]): Promise<Signed> {
  await call(on, 'POST', '/accounts', { email, password: PASSWORD, roles });
  const login = await call(on, 'POST', '/accounts/login', { email, password: PASSWORD });
  const me = await call(on, 'GET', '/accounts/me', undefined, login.body.token);
  return { id: me.body.id, token: login.body.token };
}

describe('changing the dates of a booking', () => {
  let directory: string;
  let databasePath: string;
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;
  let otherTraveller: Signed;

  const send = (method: string, path: string, body?: unknown, token?: string) => call(app, method, path, body, token);

  /** A published listing of the host's, in `mode`, with a tourist tax of 3 euros per guest and night. */
  async function listing(mode: 'instant' | 'request' = 'instant'): Promise<string> {
    const id = (await send('POST', '/listings', description, host.token)).body.id;
    await send('PUT', `/listings/${id}/tourist-tax`, { perGuestPerNight: 300 }, host.token);
    await send('PUT', `/listings/${id}/booking-mode`, { mode }, host.token);
    await send('POST', `/listings/${id}/publish`, undefined, host.token);
    return id;
  }

  /** A quote for the nights from `from` to `to` (days from today) and its booking, made by `token`. */
  async function bookingFor(
    listingId: string,
    fromDays: number,
    toDays: number,
    guests = 1,
    token = traveller.token,
  ): Promise<string> {
    const quote = await send(
      'POST',
      '/quotes',
      { listingId, checkIn: dayFromToday(fromDays), checkOut: dayFromToday(toDays), guests },
      token,
    );
    expect(quote.status).toBe(201);
    const booked = await send('POST', '/bookings', { quoteId: quote.body.id }, token);
    expect(booked.status).toBe(201);
    return booked.body.id;
  }

  /** A confirmed booking of the traveller's: nights 10, 11 and 12 from today. */
  const confirmedBooking = async (listingId: string) => bookingFor(listingId, 10, 13);

  const changeTo = (id: string, from: string, to: string, token = traveller.token) =>
    send('POST', `/bookings/${id}/change-dates`, { checkIn: from, checkOut: to }, token);

  const read = (id: string, token = traveller.token) => send('GET', `/bookings/${id}`, undefined, token);

  /** The number of notices kept for a booking, read from the database the server keeps. */
  const noticesFor = (id: string): number => {
    const db = new DatabaseSync(databasePath);
    try {
      return (db.prepare('SELECT COUNT(*) AS count FROM notices WHERE booking_id = ?').get(id) as { count: number })
        .count;
    } finally {
      db.close();
    }
  };

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), 'openstay-change-dates-'));
    databasePath = join(directory, 'openstay.db');
    app = await createApplication({ databasePath });
    await app.start(0);
    host = await signInAt(app, 'host@example.com', ['host']);
    otherHost = await signInAt(app, 'other@example.com', ['host']);
    traveller = await signInAt(app, 'traveller@example.com', ['traveller']);
    otherTraveller = await signInAt(app, 'someone@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
    rmSync(directory, { recursive: true, force: true });
  });

  describe('when the listing can give the new nights', () => {
    it('moves the stay to the new dates, and reads them back with the new lines and total', async () => {
      const id = await confirmedBooking(await listing());
      const changed = await changeTo(id, dayFromToday(10), dayFromToday(14));
      expect(changed.status).toBe(200);
      expect(changed.body).toMatchObject({
        id,
        status: 'confirmed',
        checkIn: dayFromToday(10),
        checkOut: dayFromToday(14),
        guests: 1,
        // Four nights of 120, the cleaning fee, and 3 per guest and night of tourist tax; the platform takes nothing.
        lines: [
          { label: 'Nights', for: 'host', amount: 48000 },
          { label: 'Cleaning fee', for: 'host', amount: 2500 },
          { label: 'Tourist tax', for: 'external', amount: 1200 },
          { label: 'OpenStay fee', for: 'platform', amount: 0 },
        ],
        total: 51700,
      });
      expect((await read(id)).body).toMatchObject({
        checkIn: dayFromToday(10),
        checkOut: dayFromToday(14),
        total: 51700,
      });
    });

    it('lets the new stay keep the nights the booking already held, and frees the old ones it drops', async () => {
      const listingId = await listing();
      const id = await confirmedBooking(listingId);
      // Nights 12 and 13 were the booking's own: they count as its own, not as taken.
      expect((await changeTo(id, dayFromToday(12), dayFromToday(15))).status).toBe(200);
      // Night 10 and 11 are free again: another traveller books them.
      const booked = await send(
        'POST',
        '/quotes',
        { listingId, checkIn: dayFromToday(10), checkOut: dayFromToday(12), guests: 1 },
        otherTraveller.token,
      );
      expect(booked.status).toBe(201);
    });

    it('prices the new dates at the listing terms of today, not at those of the quote', async () => {
      const listingId = await listing();
      const id = await confirmedBooking(listingId);
      await send('PUT', `/listings/${listingId}`, { ...description, nightlyPrice: 15000 }, host.token);
      await send(
        'POST',
        `/listings/${listingId}/seasonal-prices`,
        { from: dayFromToday(20), to: dayFromToday(22), nightlyPrice: 20000 },
        host.token,
      );
      // Nights 10 and 11 were quoted at 120 each; they now cost the listing's price of today, 150 each.
      const changed = await changeTo(id, dayFromToday(10), dayFromToday(12));
      expect(changed.body.lines[0]).toEqual({ label: 'Nights', for: 'host', amount: 30000 });
      expect(changed.body.total).toBe(30000 + 2500 + 600);

      // Nights 20 and 21 are in the season, at 200 each.
      const later = await changeTo(id, dayFromToday(20), dayFromToday(22));
      expect(later.body.lines[0]).toEqual({ label: 'Nights', for: 'host', amount: 40000 });
    });

    it('applies the long-stay discount the new stay earns', async () => {
      const listingId = await listing();
      await send('PUT', `/listings/${listingId}/discounts`, { weeklyPercent: 10, monthlyPercent: 0 }, host.token);
      const id = await confirmedBooking(listingId);
      const changed = await changeTo(id, dayFromToday(10), dayFromToday(17));
      expect(changed.body.lines.map((line: { label: string }) => line.label)).toEqual([
        'Nights',
        'Weekly discount',
        'Cleaning fee',
        'Tourist tax',
        'OpenStay fee',
      ]);
      expect(changed.body.lines[1]).toEqual({ label: 'Weekly discount', for: 'host', amount: -8400 });
      expect(changed.body.total).toBe(84000 - 8400 + 2500 + 2100);
    });

    it('keeps the cancellation policy and the house rules the booking was made with', async () => {
      const listingId = await listing();
      const id = await confirmedBooking(listingId);
      await send('PUT', `/listings/${listingId}`, { ...description, cancellationPolicy: 'strict' }, host.token);
      await send(
        'PUT',
        `/listings/${listingId}/house-rules`,
        { pets: true, smoking: true, events: true, checkInFrom: '17:00', checkOutBefore: '10:00' },
        host.token,
      );
      const changed = await changeTo(id, dayFromToday(10), dayFromToday(12));
      expect(changed.body.cancellationPolicy).toBe('moderate');
      expect(changed.body.houseRules).toEqual({
        pets: false,
        smoking: false,
        events: false,
        checkInFrom: '15:00',
        checkOutBefore: '11:00',
      });
    });

    it('cancels for what the new stay costs, since the cancellation works from its lines', async () => {
      const id = await confirmedBooking(await listing());
      await changeTo(id, dayFromToday(10), dayFromToday(14));
      const cancelled = await send('POST', `/bookings/${id}/cancel`, undefined, traveller.token);
      // Moderate, more than five days ahead: everything the new stay costs is owed back.
      expect(cancelled.body).toMatchObject({ status: 'cancelled', refund: { amount: 51700, status: 'owed' } });
    });

    it('is recorded in the history as changed, by the traveller, after the confirmation', async () => {
      const id = await confirmedBooking(await listing());
      await changeTo(id, dayFromToday(10), dayFromToday(12));
      const history = await send('GET', `/bookings/${id}/history`, undefined, traveller.token);
      expect(history.body).toEqual([
        { status: 'confirmed', by: null, at: expect.any(String) },
        { status: 'changed', by: traveller.id, at: expect.any(String) },
      ]);
    });

    it('does not tell the host again: no new notice is kept for the booking', async () => {
      const id = await confirmedBooking(await listing());
      expect(noticesFor(id)).toBe(1);
      await changeTo(id, dayFromToday(10), dayFromToday(14));
      expect(noticesFor(id)).toBe(1);
    });

    it('keeps the booking a confirmed one: its traveller and its host read the same booking', async () => {
      const id = await confirmedBooking(await listing());
      await changeTo(id, dayFromToday(10), dayFromToday(12));
      expect((await read(id, host.token)).body).toMatchObject({ id, status: 'confirmed', checkOut: dayFromToday(12) });
    });

    it('can be done again, and the stay becomes the last one given', async () => {
      const id = await confirmedBooking(await listing());
      await changeTo(id, dayFromToday(10), dayFromToday(12));
      expect((await changeTo(id, dayFromToday(11), dayFromToday(13))).status).toBe(200);
      expect((await read(id)).body).toMatchObject({ checkIn: dayFromToday(11), checkOut: dayFromToday(13) });
    });
  });

  describe('what it refuses', () => {
    /** Asserts that the change is refused with `status` and leaves the booking as it was. */
    async function expectRefused(id: string, from: string, to: string, status: number, error: string) {
      const before = (await read(id)).body;
      const refused = await changeTo(id, from, to);
      expect(refused.status).toBe(status);
      expect(refused.body).toEqual({ error });
      expect((await read(id)).body).toEqual(before);
    }

    it('nights another traveller holds', async () => {
      const listingId = await listing();
      const id = await confirmedBooking(listingId);
      await bookingFor(listingId, 14, 16, 1, otherTraveller.token);
      await expectRefused(id, dayFromToday(12), dayFromToday(15), 409, 'one of the nights cannot be booked');
    });

    it('nights the host has blocked', async () => {
      const listingId = await listing();
      const id = await confirmedBooking(listingId);
      await send('POST', `/listings/${listingId}/block`, { from: dayFromToday(14), to: dayFromToday(15) }, host.token);
      await expectRefused(id, dayFromToday(12), dayFromToday(15), 409, 'one of the nights cannot be booked');
    });

    it('a stay longer than the listing takes', async () => {
      const listingId = await listing();
      const id = await confirmedBooking(listingId);
      await send('PUT', `/listings/${listingId}/stay-limits`, { minNights: 1, maxNights: 5 }, host.token);
      await expectRefused(id, dayFromToday(10), dayFromToday(16), 422, 'the listing takes stays of 1 to 5 nights');
    });

    it('a stay shorter than the listing takes', async () => {
      const listingId = await listing();
      const id = await confirmedBooking(listingId);
      await send('PUT', `/listings/${listingId}/stay-limits`, { minNights: 2, maxNights: 30 }, host.token);
      await expectRefused(id, dayFromToday(10), dayFromToday(11), 422, 'the listing takes stays of 2 to 30 nights');
    });

    it('a check-in outside the booking window', async () => {
      const listingId = await listing();
      const id = await confirmedBooking(listingId);
      await send('PUT', `/listings/${listingId}/booking-window`, { minNoticeDays: 5, maxAdvanceDays: 365 }, host.token);
      await expectRefused(
        id,
        dayFromToday(2),
        dayFromToday(4),
        422,
        'the listing takes stays that start from 5 to 365 days from today',
      );
    });

    it('a check-in on a day the listing does not take', async () => {
      const listingId = await listing();
      const id = await confirmedBooking(listingId);
      const checkIn = dayFromToday(12);
      await send(
        'PUT',
        `/listings/${listingId}/arrival-days`,
        { checkInDays: [otherWeekday(checkIn)], checkOutDays: DAYS_OF_WEEK },
        host.token,
      );
      await expectRefused(
        id,
        checkIn,
        dayFromToday(14),
        422,
        `the listing takes stays that start on ${otherWeekday(checkIn)}`,
      );
    });

    it('a check-out on a day the listing does not take', async () => {
      const listingId = await listing();
      const id = await confirmedBooking(listingId);
      const checkOut = dayFromToday(14);
      await send(
        'PUT',
        `/listings/${listingId}/arrival-days`,
        { checkInDays: DAYS_OF_WEEK, checkOutDays: [otherWeekday(checkOut)] },
        host.token,
      );
      await expectRefused(
        id,
        dayFromToday(12),
        checkOut,
        422,
        `the listing takes stays that end on ${otherWeekday(checkOut)}`,
      );
    });

    it('a check-in before today', async () => {
      const id = await confirmedBooking(await listing());
      await expectRefused(id, dayFromToday(-1), dayFromToday(2), 422, 'the check-in cannot be before today');
    });

    it('more guests than the listing now takes', async () => {
      const listingId = await listing();
      const id = await bookingFor(listingId, 10, 13, 2);
      await send('PUT', `/listings/${listingId}`, { ...description, capacity: 1 }, host.token);
      await expectRefused(id, dayFromToday(10), dayFromToday(12), 422, 'the listing takes at most 1 guests');
    });

    it('a listing that is no longer published', async () => {
      const listingId = await listing();
      const id = await confirmedBooking(listingId);
      await send('POST', `/listings/${listingId}/suspend`, undefined, host.token);
      await expectRefused(id, dayFromToday(10), dayFromToday(12), 409, 'the listing is no longer published');
    });

    it('a booking that is not confirmed: one waiting for its host', async () => {
      const id = await bookingFor(await listing('request'), 10, 13);
      await expectRefused(
        id,
        dayFromToday(10),
        dayFromToday(12),
        409,
        'only a confirmed booking can have its dates changed',
      );
    });

    it('a booking that is not confirmed: one its host declined', async () => {
      const listingId = await listing('request');
      const id = await bookingFor(listingId, 10, 13);
      await send('POST', `/bookings/${id}/decline`, undefined, host.token);
      await expectRefused(
        id,
        dayFromToday(10),
        dayFromToday(12),
        409,
        'only a confirmed booking can have its dates changed',
      );
    });

    it('a booking that is not confirmed: one cancelled', async () => {
      const id = await confirmedBooking(await listing());
      await send('POST', `/bookings/${id}/cancel`, undefined, traveller.token);
      await expectRefused(
        id,
        dayFromToday(10),
        dayFromToday(12),
        409,
        'only a confirmed booking can have its dates changed',
      );
    });

    it("the host of the booking's listing, who may read it but not change it", async () => {
      const id = await confirmedBooking(await listing());
      const refused = await changeTo(id, dayFromToday(10), dayFromToday(12), host.token);
      expect(refused).toEqual({
        status: 403,
        body: { error: 'only the traveller of the booking can change its dates' },
      });
      expect((await read(id)).body).toMatchObject({ checkOut: dayFromToday(13) });
    });

    it('another traveller, who is told there is no such booking', async () => {
      const id = await confirmedBooking(await listing());
      const refused = await changeTo(id, dayFromToday(10), dayFromToday(12), otherTraveller.token);
      expect(refused).toEqual({ status: 404, body: { error: 'there is no such booking' } });
    });

    it('someone else who is not the host of the listing, told the same as for another traveller', async () => {
      const id = await confirmedBooking(await listing());
      const refused = await changeTo(id, dayFromToday(10), dayFromToday(12), otherHost.token);
      expect(refused).toEqual({ status: 404, body: { error: 'there is no such booking' } });
    });

    it('an anonymous caller, who must sign in', async () => {
      const id = await confirmedBooking(await listing());
      const refused = await send('POST', `/bookings/${id}/change-dates`, {
        checkIn: dayFromToday(10),
        checkOut: dayFromToday(12),
      });
      expect(refused).toEqual({ status: 401, body: { error: 'a valid bearer token is required' } });
    });

    it('a booking that does not exist', async () => {
      const refused = await changeTo('00000000-0000-0000-0000-000000000000', dayFromToday(10), dayFromToday(12));
      expect(refused).toEqual({ status: 404, body: { error: 'there is no such booking' } });
    });

    it('a body that is not an object', async () => {
      const id = await confirmedBooking(await listing());
      const refused = await send('POST', `/bookings/${id}/change-dates`, ['2026-01-01'], traveller.token);
      expect(refused).toEqual({ status: 400, body: { error: 'the body must be a JSON object' } });
    });

    it('dates that are not strings', async () => {
      const id = await confirmedBooking(await listing());
      const refused = await send('POST', `/bookings/${id}/change-dates`, { checkIn: 10 }, traveller.token);
      expect(refused.status).toBe(400);
    });

    it('dates that are not real, or a range with no night', async () => {
      const id = await confirmedBooking(await listing());
      const notReal = await send(
        'POST',
        `/bookings/${id}/change-dates`,
        { checkIn: '2030-02-30', checkOut: '2030-03-02' },
        traveller.token,
      );
      expect(notReal.status).toBe(422);
      const noNight = await changeTo(id, dayFromToday(12), dayFromToday(12));
      expect(noNight.status).toBe(422);
    });

    it('a refused change leaves no history entry and keeps the nights it held', async () => {
      const listingId = await listing();
      const id = await confirmedBooking(listingId);
      await bookingFor(listingId, 14, 16, 1, otherTraveller.token);
      await changeTo(id, dayFromToday(12), dayFromToday(15));
      const history = await send('GET', `/bookings/${id}/history`, undefined, traveller.token);
      expect(history.body.map((entry: { status: string }) => entry.status)).toEqual(['confirmed']);
      // Nights 10 to 12 are still the booking's: another traveller cannot take them.
      const taken = await send(
        'POST',
        '/quotes',
        { listingId, checkIn: dayFromToday(11), checkOut: dayFromToday(12), guests: 1 },
        otherTraveller.token,
      );
      expect(taken.status).toBe(409);
    });
  });
});
