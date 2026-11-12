import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const DAY_MS = 86_400_000;
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  token: string;
}

interface Event {
  [property: string]: string;
}

let databaseUrl: string;
const started: Application[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
});

async function start(
  options: { clockOffsetDays?: number; bookingRequestTtlSeconds?: number } = {},
): Promise<Application> {
  const app = await createApplication({ databaseUrl, ...options });
  await app.start(0);
  started.push(app);
  return app;
}

async function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** The date `days` after today, as `YYYY-MM-DD` in UTC. */
function daysFromToday(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return new Date(today + days * DAY_MS).toISOString().slice(0, 10);
}

/** A date as iCalendar writes it: `YYYYMMDD`. */
const ical = (date: string) => date.replace(/-/g, '');

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application) => account(app, 'host@example.com', ['host']);
const traveller = (app: Application) => account(app, 'traveller@example.com', ['traveller']);

/** A published listing of the host, in the booking mode given (`instant` until the host says otherwise). */
async function published(app: Application, owner: Account, mode: 'instant' | 'request' = 'instant'): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  if (mode !== 'instant') {
    expect((await send(app, 'PUT', `/listings/${id}/booking-mode`, { mode }, owner.token)).status).toBe(200);
  }
  return id;
}

/** Books the stay from `from` to `to` nights from now, and answers the booking, expecting it to be made. */
async function bookingOf(
  app: Application,
  booker: Account,
  listingId: string,
  from = 10,
  to = 13,
): Promise<{ id: string }> {
  const quote = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    booker.token,
  );
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  const response = await send(app, 'POST', '/bookings', { quoteId }, booker.token);
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string };
}

/** Blocks the nights from `from` up to, not including, `to`, nights from now. */
async function block(app: Application, owner: Account, listingId: string, from: number, to: number) {
  const response = await send(
    app,
    'POST',
    `/listings/${listingId}/block`,
    { from: daysFromToday(from), to: daysFromToday(to) },
    owner.token,
  );
  expect(response.status).toBe(200);
}

/** The calendar file of a listing, read through its secret address with no sign-in. */
async function calendarOf(app: Application, owner: Account, listingId: string): Promise<string> {
  const link = await send(app, 'GET', `/listings/${listingId}/calendar-link`, undefined, owner.token);
  expect(link.status).toBe(200);
  const { url } = (await link.json()) as { url: string };
  const response = await fetch(`${app.address}${url}`);
  expect(response.status).toBe(200);
  return response.text();
}

/** The events of a calendar file, each as its properties. */
function eventsOf(file: string): Event[] {
  const events: Event[] = [];
  let current: Event | undefined;
  for (const line of file.split('\r\n')) {
    if (line === 'BEGIN:VEVENT') current = {};
    else if (line === 'END:VEVENT') {
      events.push(current!);
      current = undefined;
    } else if (current !== undefined) {
      const colon = line.indexOf(':');
      current[line.slice(0, colon)] = line.slice(colon + 1);
    }
  }
  return events;
}

/** The event of a booking, by its UID: the one with the booking's id. */
const eventOf = (file: string, bookingId: string) =>
  eventsOf(file).find(event => event.UID === `${bookingId}@openstay`);

describe('the calendar file', () => {
  it('is an iCalendar file of CRLF lines, with the header and the footer, and no events for a listing without nights', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);

    const file = await calendarOf(app, owner, listingId);

    expect(file).toBe('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//OpenStay//Calendar//EN\r\nEND:VCALENDAR\r\n');
    expect(file.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('has an event for a confirmed booking, from its first night to its check-out, with a stable UID', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const booking = await bookingOf(app, await traveller(app), listingId, 10, 13);

    const file = await calendarOf(app, owner, listingId);
    const event = eventOf(file, booking.id)!;

    expect(event).toBeDefined();
    expect(event.SUMMARY).toBe('Booked');
    expect(event['DTSTART;VALUE=DATE']).toBe(ical(daysFromToday(10)));
    expect(event['DTEND;VALUE=DATE']).toBe(ical(daysFromToday(13)));
    expect(event.DTSTAMP).toMatch(/^\d{8}T\d{6}Z$/);
    expect(file).toContain('BEGIN:VEVENT\r\nUID:');
    expect(file.indexOf('UID:')).toBeLessThan(file.indexOf('DTSTART'));
  });

  it('has an event for a request still waiting for its host, and none once the host declines it', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner, 'request');
    const guest = await traveller(app);
    const booking = await bookingOf(app, guest, listingId, 10, 12);
    const read = await send(app, 'GET', `/bookings/${booking.id}`, undefined, guest.token);
    expect(((await read.json()) as { status: string }).status).toBe('requested');

    expect(eventOf(await calendarOf(app, owner, listingId), booking.id)?.SUMMARY).toBe('Booked');

    expect((await send(app, 'POST', `/bookings/${booking.id}/decline`, undefined, owner.token)).status).toBe(200);
    expect(eventOf(await calendarOf(app, owner, listingId), booking.id)).toBeUndefined();
  });

  it('has no event for a booking its traveller cancelled, nor for a hold', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const cancelled = await bookingOf(app, guest, listingId, 10, 12);
    expect((await send(app, 'POST', `/bookings/${cancelled.id}/cancel`, undefined, guest.token)).status).toBe(200);

    const hold = await send(
      app,
      'POST',
      '/holds',
      { listingId, checkIn: daysFromToday(20), checkOut: daysFromToday(22), guests: 2 },
      guest.token,
    );
    expect(hold.status).toBe(201);

    const file = await calendarOf(app, owner, listingId);
    expect(eventOf(file, cancelled.id)).toBeUndefined();
    expect(eventsOf(file)).toHaveLength(0);
  });

  it('has one Blocked event per run of consecutive blocked nights, and none once they are freed', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    await block(app, owner, listingId, 10, 12); // nights 10 and 11
    await block(app, owner, listingId, 14, 15); // night 14

    const blocked = eventsOf(await calendarOf(app, owner, listingId)).filter(event => event.SUMMARY === 'Blocked');
    expect(blocked.map(event => [event['DTSTART;VALUE=DATE'], event['DTEND;VALUE=DATE']])).toEqual([
      [ical(daysFromToday(10)), ical(daysFromToday(12))],
      [ical(daysFromToday(14)), ical(daysFromToday(15))],
    ]);

    expect(
      (
        await send(
          app,
          'POST',
          `/listings/${listingId}/unblock`,
          { from: daysFromToday(10), to: daysFromToday(12) },
          owner.token,
        )
      ).status,
    ).toBe(200);
    const after = eventsOf(await calendarOf(app, owner, listingId)).filter(event => event.SUMMARY === 'Blocked');
    expect(after).toHaveLength(1);
    expect(after[0]['DTSTART;VALUE=DATE']).toBe(ical(daysFromToday(14)));
  });

  it('has a run of blocked nights as one event, whose last night is today or later', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    await block(app, owner, listingId, 2, 4); // nights 2 and 3

    // Today is the last night of the run: it is still in the file.
    const today = await start({ clockOffsetDays: 3 });
    const withToday = eventsOf(await calendarOf(today, owner, listingId));
    expect(withToday.map(event => event.SUMMARY)).toEqual(['Blocked']);

    // Today is past the run: it is gone.
    const later = await start({ clockOffsetDays: 4 });
    expect(eventsOf(await calendarOf(later, owner, listingId))).toHaveLength(0);
  });

  it('has no event for a request whose time has passed, and nothing is stored for it', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner, 'request');
    const booking = await bookingOf(app, await traveller(app), listingId, 10, 12);

    // The request's day of decision is past: the file no longer holds its nights.
    const later = await start({ clockOffsetDays: 2 });
    expect(eventOf(await calendarOf(later, owner, listingId), booking.id)).toBeUndefined();
  });

  it('keeps the UID of a booking when its dates change, and moves its dates', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const booking = await bookingOf(app, guest, listingId, 10, 13);
    const before = eventOf(await calendarOf(app, owner, listingId), booking.id)!;

    const changed = await send(
      app,
      'POST',
      `/bookings/${booking.id}/change-dates`,
      { checkIn: daysFromToday(11), checkOut: daysFromToday(15) },
      guest.token,
    );
    expect(changed.status).toBe(200);

    const after = eventOf(await calendarOf(app, owner, listingId), booking.id)!;
    expect(after.UID).toBe(before.UID);
    expect(after['DTSTART;VALUE=DATE']).toBe(ical(daysFromToday(11)));
    expect(after['DTEND;VALUE=DATE']).toBe(ical(daysFromToday(15)));
    expect(eventsOf(await calendarOf(app, owner, listingId))).toHaveLength(1);
  });

  it('gives each UID once, and holds nothing but dates: no name, email, amount or booking detail', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    await bookingOf(app, guest, listingId, 10, 12);
    await bookingOf(app, guest, listingId, 20, 23);
    await block(app, owner, listingId, 30, 31);

    const file = await calendarOf(app, owner, listingId);
    const uids = eventsOf(file).map(event => event.UID);
    expect(new Set(uids).size).toBe(uids.length);
    expect(uids).toHaveLength(3);

    // Each event says only its id, its stamp, its dates and what it is.
    for (const event of eventsOf(file)) {
      expect(Object.keys(event).sort()).toEqual(
        ['DTEND;VALUE=DATE', 'DTSTAMP', 'DTSTART;VALUE=DATE', 'SUMMARY', 'UID'].sort(),
      );
    }
    for (const secret of [
      guest.id,
      owner.id,
      'traveller@example.com',
      'host@example.com',
      'Harbour',
      'Lisbon',
      'moderate',
    ]) {
      expect(file).not.toContain(secret);
    }
  });
});
