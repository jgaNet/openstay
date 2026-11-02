import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApplication, Application } from '../app';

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

interface Booking {
  id: string;
  status: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: { label: string; for: string; amount: number }[];
  total: number;
  cancellationPolicy: string;
  houseRules: unknown;
}

interface Version {
  version: number;
  since: string;
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: { label: string; for: string; amount: number }[];
  total: number;
  cancellationPolicy: string;
  houseRules: unknown;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-conditions-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

const databasePath = () => join(directory, 'openstay.db');

async function start(): Promise<Application> {
  const app = await createApplication({ databasePath: databasePath() });
  await app.start(0);
  started.push(app);
  return app;
}

function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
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

async function bookingRead(app: Application, id: string, viewer: Account): Promise<Booking> {
  const response = await send(app, 'GET', `/bookings/${id}`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Booking;
}

async function conditionsOf(app: Application, id: string, viewer: Account): Promise<Version[]> {
  const response = await send(app, 'GET', `/bookings/${id}/conditions`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Version[];
}

async function historyOf(app: Application, id: string, viewer: Account): Promise<{ status: string; at: string }[]> {
  const response = await send(app, 'GET', `/bookings/${id}/history`, undefined, viewer.token);
  expect(response.status).toBe(200);
  return (await response.json()) as { status: string; at: string }[];
}

/** Moves the stay of a booking to new dates, as its traveller, and expects the change to be made. */
async function changeDates(app: Application, id: string, traveller: Account, from: number, to: number) {
  const response = await send(
    app,
    'POST',
    `/bookings/${id}/change-dates`,
    { checkIn: daysFromToday(from), checkOut: daysFromToday(to) },
    traveller.token,
  );
  expect(response.status).toBe(200);
}

describe('the conditions of a booking', () => {
  it('has one version for a booking confirmed at once: the booking own, since it was made, by its traveller', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);

    const before = Date.now();
    const id = await bookingOf(app, guest, listingId);
    const booking = await bookingRead(app, id, guest);
    const [history] = await historyOf(app, id, guest);
    const conditions = await conditionsOf(app, id, guest);

    expect(conditions).toEqual([
      {
        version: 1,
        since: history.at,
        by: guest.id,
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        guests: 2,
        lines: booking.lines,
        total: booking.total,
        cancellationPolicy: 'moderate',
        houseRules: booking.houseRules,
      },
    ]);
    expect(Date.parse(conditions[0].since)).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(conditions[0].since)).toBeLessThanOrEqual(Date.now());
    // Three nights at 12000, the cleaning fee: the lines of the quote, as the booking gives them.
    expect(conditions[0].total).toBe(38500);
  });

  it('starts a request with its own first version by its traveller, and the host decisions add no version', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner, 'request');
    const id = await bookingOf(app, guest, listingId);
    const [first] = await conditionsOf(app, id, guest);
    expect(first).toMatchObject({ version: 1, by: guest.id, since: (await historyOf(app, id, guest))[0].at });

    expect((await send(app, 'POST', `/bookings/${id}/accept`, undefined, owner.token)).status).toBe(200);
    expect(await conditionsOf(app, id, owner)).toEqual([first]);
  });

  it('adds a version when the dates change: since the change, by the traveller who changed them, and the first kept as it was', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);
    const [first] = await conditionsOf(app, id, guest);

    await changeDates(app, id, guest, 15, 19);
    const conditions = await conditionsOf(app, id, guest);
    const booking = await bookingRead(app, id, guest);
    const changed = (await historyOf(app, id, guest)).filter(entry => entry.status === 'changed');

    expect(conditions).toHaveLength(2);
    expect(conditions[0]).toEqual(first);
    expect(conditions[1]).toEqual({
      version: 2,
      since: changed[0].at,
      by: guest.id,
      checkIn: daysFromToday(15),
      checkOut: daysFromToday(19),
      guests: 2,
      lines: booking.lines,
      total: booking.total,
      cancellationPolicy: 'moderate',
      houseRules: booking.houseRules,
    });
    // Four nights at 12000, and the cleaning fee.
    expect(conditions[1].total).toBe(50500);
  });

  it('adds a version for each change of dates, in the order they were made', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);

    await changeDates(app, id, guest, 15, 18);
    await changeDates(app, id, guest, 20, 22);
    const conditions = await conditionsOf(app, id, guest);

    expect(conditions.map(version => [version.version, version.checkIn, version.checkOut])).toEqual([
      [1, daysFromToday(10), daysFromToday(13)],
      [2, daysFromToday(15), daysFromToday(18)],
      [3, daysFromToday(20), daysFromToday(22)],
    ]);
    expect(conditions.map(version => version.since)).toEqual([...conditions.map(version => version.since)].sort());
  });

  it('never rewrites a version: the host later changing the listing or the booking leaves every version as it was', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);
    await changeDates(app, id, guest, 15, 19);
    const before = await conditionsOf(app, id, guest);

    expect(
      (
        await send(
          app,
          'PUT',
          `/listings/${listingId}`,
          { ...DESCRIPTION, nightlyPrice: 99900, cancellationPolicy: 'strict' },
          owner.token,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await send(
          app,
          'PUT',
          `/listings/${listingId}/house-rules`,
          { pets: true, smoking: true, events: true, checkInFrom: '08:00', checkOutBefore: '09:00' },
          owner.token,
        )
      ).status,
    ).toBe(200);
    expect((await send(app, 'POST', `/bookings/${id}/cancel`, undefined, guest.token)).status).toBe(200);

    expect(await conditionsOf(app, id, guest)).toEqual(before);
    expect(await conditionsOf(app, id, owner)).toEqual(before);
  });

  it('is read by its traveller and its host, and by nobody else: a stranger and an unknown id get a 404', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const stranger = await traveller(app, 'stranger@example.com');
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId);

    expect(await conditionsOf(app, id, owner)).toHaveLength(1);
    expect((await send(app, 'GET', `/bookings/${id}/conditions`, undefined, stranger.token)).status).toBe(404);
    expect((await send(app, 'GET', '/bookings/not-a-booking/conditions', undefined, guest.token)).status).toBe(404);
  });

  it('refuses without a signed-in account', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId);

    expect((await send(app, 'GET', `/bookings/${id}/conditions`)).status).toBe(401);
  });

  it('writes no version for a change that is refused', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const id = await bookingOf(app, guest, listingId, 10, 13);
    const before = await conditionsOf(app, id, guest);

    // The listing blocks the night the new stay would take, so the change is refused.
    const blocked = await send(
      app,
      'POST',
      `/listings/${listingId}/block`,
      { from: daysFromToday(15), to: daysFromToday(16) },
      owner.token,
    );
    expect(blocked.status).toBe(200);
    const refused = await send(
      app,
      'POST',
      `/bookings/${id}/change-dates`,
      { checkIn: daysFromToday(15), checkOut: daysFromToday(18) },
      guest.token,
    );
    expect(refused.status).toBe(409);
    expect(await conditionsOf(app, id, guest)).toEqual(before);
  });

  it('gives a booking made before its conditions were kept a first version from its quote, and a second when its dates changed', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const plain = await bookingOf(app, guest, listingId, 10, 13);
    const changed = await bookingOf(app, guest, listingId, 20, 23);
    await changeDates(app, changed, guest, 25, 29);
    const originalOfChanged = { checkIn: daysFromToday(20), checkOut: daysFromToday(23), total: 38500 };
    const plainBefore = await conditionsOf(app, plain, guest);
    const changedBefore = await conditionsOf(app, changed, guest);
    await app.stop();
    started.splice(started.indexOf(app), 1);

    // A database written before conditions were kept: no versions at all, only the bookings and their quotes.
    const database = new DatabaseSync(databasePath());
    database.exec('DELETE FROM booking_conditions');
    database.close();

    const reopened = await start();
    expect(await conditionsOf(reopened, plain, guest)).toEqual(plainBefore);
    const [first, second] = await conditionsOf(reopened, changed, guest);
    expect(first).toEqual(changedBefore[0]);
    expect(first).toMatchObject({
      version: 1,
      by: guest.id,
      checkIn: originalOfChanged.checkIn,
      checkOut: originalOfChanged.checkOut,
      total: originalOfChanged.total,
    });
    expect(second).toEqual(changedBefore[1]);
    expect(second).toMatchObject({ version: 2, checkIn: daysFromToday(25), checkOut: daysFromToday(29) });
    expect(await conditionsOf(reopened, changed, guest)).toHaveLength(2);
  });
});
