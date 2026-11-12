import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const DAY_MS = 86_400_000;
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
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

interface Line {
  label: string;
  for: string;
  amount: number;
}

interface BookingBody {
  id: string;
  status: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: Line[];
  total: number;
  cancellationPolicy: string;
  houseRules: { pets: boolean; smoking: boolean; events: boolean; checkInFrom: string; checkOutBefore: string };
  contact?: { email: string };
}

interface Entry {
  status: string;
  by: string | null;
  at: string;
}

let databaseUrl: string;
const started: Application[] = [];
const servers: Server[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

async function start(notifyUrl?: string): Promise<Application> {
  const app = await createApplication({ databaseUrl, notifyUrl });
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

/** The name of the day of the week of the date `days` after today. */
function dayNameOf(days: number): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  const weekday = new Date(today + days * DAY_MS).getUTCDay();
  return DAYS[(weekday + 6) % 7];
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);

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

/** Books the stay from `from` to `to`, nights from now, and answers the booking's id, expecting it to be made. */
async function bookingOf(app: Application, booker: Account, listingId: string, from = 10, to = 13): Promise<string> {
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
  return ((await response.json()) as { id: string }).id;
}

async function read(app: Application, id: string, viewer: Account): Promise<BookingBody> {
  const response = await send(app, 'GET', `/bookings/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as BookingBody;
}

/** Asks to change a booking's dates to the nights from `from` to `to` from now, as `actor`. */
async function changeTo(app: Application, id: string, actor: Account, from: number, to: number): Promise<Response> {
  return send(
    app,
    'POST',
    `/bookings/${id}/change-dates`,
    { checkIn: daysFromToday(from), checkOut: daysFromToday(to) },
    actor.token,
  );
}

/** A quote for a stay, as `booker` asks for it: the status it answers, so a test can see whether the nights are free. */
async function quoteStatus(app: Application, booker: Account, listingId: string, from: number, to: number) {
  const response = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    booker.token,
  );
  return response.status;
}

/** A notification service on this machine that accepts every notice it receives, and keeps what it received. */
async function acceptingService(): Promise<{ url: string; received: { bookingId: string }[] }> {
  const received: { bookingId: string }[] = [];
  const server = createServer((request, response) => {
    let text = '';
    request.setEncoding('utf8');
    request.on('data', chunk => (text += chunk));
    request.on('end', () => {
      received.push(JSON.parse(text) as { bookingId: string });
      response.statusCode = 204;
      response.end();
    });
  });
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/notify`, received };
}

describe('changing the dates of a confirmed booking', () => {
  it('moves the stay to the new dates, with the new lines and total, and keeps the booking', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);
    expect((await read(app, id, guest)).total).toBe(38500);

    const response = await changeTo(app, id, guest, 20, 22);
    expect(response.status).toBe(200);
    const changed = (await response.json()) as BookingBody;

    expect(changed.id).toBe(id);
    expect(changed.status).toBe('confirmed');
    expect(changed.checkIn).toBe(daysFromToday(20));
    expect(changed.checkOut).toBe(daysFromToday(22));
    expect(changed.guests).toBe(2);
    expect(changed.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 24000 },
      { label: 'Cleaning fee', for: 'host', amount: 2500 },
      { label: 'Tourist tax', for: 'external', amount: 0 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ]);
    expect(changed.total).toBe(26500);
    // Reading the booking afterwards shows the same, and the new total is what is due.
    expect(await read(app, id, guest)).toEqual({
      ...changed,
      payment: {
        status: 'due',
        amount: 26500,
        fee: 0,
        refunded: 0,
        dueBy: expect.any(String),
        verified: false,
        disputed: false,
        transfer: null,
      },
    });
  });

  it('prices the new stay at the listing terms of today: seasonal prices and the tourist tax', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);

    // The host changes the terms after the booking: a season for the new nights, and a tourist tax.
    const season = await send(
      app,
      'POST',
      `/listings/${listingId}/seasonal-prices`,
      { from: daysFromToday(20), to: daysFromToday(22), nightlyPrice: 15000 },
      owner.token,
    );
    expect(season.status).toBe(200);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/tourist-tax`, { perGuestPerNight: 100 }, owner.token)).status,
    ).toBe(200);

    const changed = (await (await changeTo(app, id, guest, 20, 22)).json()) as BookingBody;
    // 2 nights at 15000, the cleaning fee, and the tax: 2 guests times 2 nights times 100.
    expect(changed.lines).toEqual([
      { label: 'Nights', for: 'host', amount: 30000 },
      { label: 'Cleaning fee', for: 'host', amount: 2500 },
      { label: 'Tourist tax', for: 'external', amount: 400 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ]);
    expect(changed.total).toBe(32900);
  });

  it('prices the new nights under the city rule each night has today, as a quote would, and keeps the booking tax', async () => {
    const app = await createApplication({ databaseUrl, adminEmails: 'admin@example.com' });
    await app.start(0);
    started.push(app);
    const admin = await account(app, 'admin@example.com', ['traveller']);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);

    // The city's rules come after the booking: 100 a guest and night from day 15, and 500 from day 21.
    for (const [from, amount] of [
      [daysFromToday(15), 100],
      [daysFromToday(21), 500],
    ]) {
      const set = await send(
        app,
        'PUT',
        '/admin/cities/Lisbon/tourist-tax',
        { kind: 'per-guest-night', amount, childrenUnder: null, from },
        admin.token,
      );
      expect(set.status).toBe(200);
    }

    const changed = (await (await changeTo(app, id, guest, 20, 22)).json()) as BookingBody;
    // Night 20 at 100 and night 21 at 500, for 2 guests each.
    expect(changed.lines.find(line => line.label === 'Tourist tax')).toEqual({
      label: 'Tourist tax',
      for: 'external',
      amount: 2 * 100 + 2 * 500,
    });
  });

  it("keeps the booking's own cancellation policy and house rules, not the listing's new ones", async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);

    expect(
      (await send(app, 'PUT', `/listings/${listingId}`, { ...DESCRIPTION, cancellationPolicy: 'strict' }, owner.token))
        .status,
    ).toBe(200);
    expect(
      (
        await send(
          app,
          'PUT',
          `/listings/${listingId}/house-rules`,
          { pets: true, smoking: false, events: false, checkInFrom: '14:00', checkOutBefore: '10:00' },
          owner.token,
        )
      ).status,
    ).toBe(200);

    const changed = (await (await changeTo(app, id, guest, 20, 22)).json()) as BookingBody;
    expect(changed.cancellationPolicy).toBe('moderate');
    expect(changed.houseRules).toEqual({
      pets: false,
      smoking: false,
      events: false,
      checkInFrom: '15:00',
      checkOutBefore: '11:00',
    });
  });

  it('frees the nights the new stay does not keep, and holds the ones it does', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const other = await traveller(app, 'other@example.com');
    const listingId = await published(app, owner);
    // The first guest holds the nights 10, 11 and 12.
    const id = await bookingOf(app, guest, listingId, 10, 13);

    // The new stay keeps 11 and 12 (its own) and takes 13: night 10 is free again.
    expect((await changeTo(app, id, guest, 11, 14)).status).toBe(200);

    expect(await quoteStatus(app, other, listingId, 13, 14)).toBe(409);
    await bookingOf(app, other, listingId, 10, 11);
  });

  it('may keep nights it already holds, in a stay that starts or ends on them', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);

    // A stay that is a subset of its own nights, and one that extends them, are both the booking's own nights.
    expect((await changeTo(app, id, guest, 10, 12)).status).toBe(200);
    expect((await changeTo(app, id, guest, 9, 14)).status).toBe(200);
  });

  it('refuses a new stay with a night taken by someone else, and leaves the booking as it was', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const other = await traveller(app, 'other@example.com');
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);
    await bookingOf(app, other, listingId, 20, 21);
    const before = await read(app, id, guest);

    const response = await changeTo(app, id, guest, 19, 22);
    expect(response.status).toBe(409);
    expect(await read(app, id, guest)).toEqual(before);
    // The booking still holds its old nights: night 10 cannot be booked by someone else.
    expect(await quoteStatus(app, other, listingId, 10, 11)).toBe(409);
  });

  it('refuses a new stay for the dates a quote would refuse, and leaves the booking as it was', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);
    const before = await read(app, id, guest);

    // A stay longer than the listing takes.
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/stay-limits`, { minNights: 1, maxNights: 3 }, owner.token))
        .status,
    ).toBe(200);
    expect((await changeTo(app, id, guest, 20, 24)).status).toBe(422);
    expect(await read(app, id, guest)).toEqual(before);

    // A check-in outside the booking window.
    expect(
      (
        await send(
          app,
          'PUT',
          `/listings/${listingId}/booking-window`,
          { minNoticeDays: 0, maxAdvanceDays: 30 },
          owner.token,
        )
      ).status,
    ).toBe(200);
    expect((await changeTo(app, id, guest, 40, 42)).status).toBe(422);

    // A check-in on a day the listing does not take.
    const allowed = DAYS.filter(day => day !== dayNameOf(20));
    expect(
      (
        await send(
          app,
          'PUT',
          `/listings/${listingId}/arrival-days`,
          { checkInDays: allowed, checkOutDays: DAYS },
          owner.token,
        )
      ).status,
    ).toBe(200);
    expect((await changeTo(app, id, guest, 20, 22)).status).toBe(422);

    expect(await read(app, id, guest)).toEqual(before);
  });

  it('refuses a new stay that starts before today, or ends before it starts', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);

    expect((await changeTo(app, id, guest, -1, 2)).status).toBe(422);
    expect((await changeTo(app, id, guest, 5, 5)).status).toBe(422);
    expect((await changeTo(app, id, guest, 5, 4)).status).toBe(422);
  });

  it('refuses a new stay the listing cannot take for its guests now, as a quote would', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);

    // The host lowers the capacity to one guest: the booking, of two, cannot be moved to a stay of this listing.
    expect(
      (await send(app, 'PUT', `/listings/${listingId}`, { ...DESCRIPTION, capacity: 1 }, owner.token)).status,
    ).toBe(200);
    expect((await changeTo(app, id, guest, 20, 22)).status).toBe(422);
  });

  it('refuses a new stay while the listing is not published', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);

    expect((await send(app, 'POST', `/listings/${listingId}/suspend`, undefined, owner.token)).status).toBe(200);
    expect((await changeTo(app, id, guest, 20, 22)).status).toBe(409);
  });

  it('refuses a booking that is not confirmed, as a conflict', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const requestable = await published(app, owner, 'request');
    const requested = await bookingOf(app, guest, requestable, 10, 13);
    expect((await changeTo(app, requested, guest, 20, 22)).status).toBe(409);

    expect((await send(app, 'POST', `/bookings/${requested}/decline`, undefined, owner.token)).status).toBe(200);
    expect((await changeTo(app, requested, guest, 20, 22)).status).toBe(409);

    const instant = await published(app, owner);
    const cancelled = await bookingOf(app, guest, instant, 10, 13);
    expect((await send(app, 'POST', `/bookings/${cancelled}/cancel`, undefined, guest.token)).status).toBe(200);
    expect((await changeTo(app, cancelled, guest, 20, 22)).status).toBe(409);
  });

  it('is made only by the traveller: the host is refused, anyone else sees no such booking', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const stranger = await traveller(app, 'stranger@example.com');
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);
    const before = await read(app, id, guest);

    expect((await changeTo(app, id, owner, 20, 22)).status).toBe(403);
    expect((await changeTo(app, id, stranger, 20, 22)).status).toBe(404);
    expect(
      (
        await send(app, 'POST', `/bookings/${id}/change-dates`, {
          checkIn: daysFromToday(20),
          checkOut: daysFromToday(22),
        })
      ).status,
    ).toBe(401);
    expect((await changeTo(app, 'no-such-booking', guest, 20, 22)).status).toBe(404);

    expect(await read(app, id, guest)).toEqual(before);
  });

  it('needs both dates, as the body says', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);

    const missing = await send(
      app,
      'POST',
      `/bookings/${id}/change-dates`,
      { checkIn: daysFromToday(20) },
      guest.token,
    );
    expect(missing.status).toBe(400);
  });

  it('is a changed step of the history, made by its traveller', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);

    expect((await changeTo(app, id, guest, 20, 22)).status).toBe(200);

    const history = (await (
      await send(app, 'GET', `/bookings/${id}/history`, undefined, owner.token)
    ).json()) as Entry[];
    expect(history.map(entry => [entry.status, entry.by])).toEqual([
      ['confirmed', null],
      ['changed', guest.id],
    ]);
    expect(history[1].at).toEqual(expect.any(String));
  });

  it('does not notify the host again: the booking is the same booking', async () => {
    const service = await acceptingService();
    const app = await start(service.url);
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);
    for (let i = 0; i < 100 && service.received.length < 1; i++) {
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    expect(service.received.map(notice => notice.bookingId)).toEqual([id]);

    expect((await changeTo(app, id, guest, 20, 22)).status).toBe(200);
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(service.received.map(notice => notice.bookingId)).toEqual([id]);
  });

  it('is kept after the application restarts', async () => {
    const first = await start();
    const owner = await host(first);
    const guest = await traveller(first);
    const listingId = await published(first, owner);
    const id = await bookingOf(first, guest, listingId, 10, 13);
    expect((await changeTo(first, id, guest, 20, 22)).status).toBe(200);
    await first.stop();
    started.splice(started.indexOf(first), 1);

    const second = await start();
    const booking = await read(second, id, guest);
    expect(booking.checkIn).toBe(daysFromToday(20));
    expect(booking.total).toBe(26500);
  });
});
