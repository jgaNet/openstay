import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const ADMIN = 'admin@example.com';

const DESCRIPTION = {
  title: 'Canal flat',
  city: 'Bruges',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

/** This year and the next, as the machine counts them: the stays of these tests are in the next one, and one crosses the new year. */
const THIS_YEAR = Number(new Date().toISOString().slice(0, 4));
const NEXT_YEAR = THIS_YEAR + 1;

interface Account {
  id: string;
  token: string;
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

async function start(): Promise<Application> {
  const app = await createApplication({ databaseUrl, adminEmails: ADMIN });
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
const traveller = (app: Application, email = 'traveller@example.com') => account(app, email, ['traveller']);
const administrator = (app: Application) => account(app, ADMIN, ['host']);

/** A published listing of the host in `Bruges`, booking at once (`instant`) or on request. */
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

/** Asks for a quote of the stay and books it: answers the booking's response, whatever it is. */
async function book(app: Application, booker: Account, listingId: string, checkIn: string, checkOut: string) {
  const quote = await send(app, 'POST', '/quotes', { listingId, checkIn, checkOut, guests: 2 }, booker.token);
  expect(quote.status).toBe(201);
  const quoteId = ((await quote.json()) as { id: string }).id;
  return send(app, 'POST', '/bookings', { quoteId }, booker.token);
}

/** Books the stay, expecting it to be made, and answers the booking's id. */
async function bookingOf(app: Application, booker: Account, listingId: string, checkIn: string, checkOut: string) {
  const response = await book(app, booker, listingId, checkIn, checkOut);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** The stays of these tests: 8 nights, then 3, then 2, all in the next year. */
const EIGHT = [`${NEXT_YEAR}-03-01`, `${NEXT_YEAR}-03-09`] as const;
const THREE = [`${NEXT_YEAR}-04-01`, `${NEXT_YEAR}-04-04`] as const;
const TWO = [`${NEXT_YEAR}-04-10`, `${NEXT_YEAR}-04-12`] as const;

async function setCap(app: Application, city: string, nights: number | null, token: string) {
  const response = await send(app, 'PUT', `/admin/cities/${encodeURIComponent(city)}/night-cap`, { nights }, token);
  expect(response.status).toBe(200);
  return (await response.json()) as { nights: number | null };
}

async function nightsBooked(app: Application, listingId: string, year: number, token: string) {
  const response = await send(app, 'GET', `/listings/${listingId}/nights-booked?year=${year}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as { year: number; nights: number; cap: number | null };
}

async function statusOf(app: Application, bookingId: string, token: string): Promise<string> {
  const response = await send(app, 'GET', `/bookings/${bookingId}`, undefined, token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { status: string }).status;
}

describe('the administrators set and read a city’s night cap', () => {
  it('sets, replaces and lifts it under any case of the city, and reads it so', async () => {
    const app = await start();
    const admin = await administrator(app);

    expect(await (await send(app, 'GET', '/admin/cities/Bruges/night-cap', undefined, admin.token)).json()).toEqual({
      nights: null,
    });
    expect(await setCap(app, 'Bruges', 10, admin.token)).toEqual({ nights: 10 });
    for (const name of ['bruges', 'BRUGES']) {
      const read = await send(app, 'GET', `/admin/cities/${name}/night-cap`, undefined, admin.token);
      expect(await read.json()).toEqual({ nights: 10 });
    }
    expect(await setCap(app, 'BRUGES', 4, admin.token)).toEqual({ nights: 4 });
    expect(await setCap(app, 'bruges', null, admin.token)).toEqual({ nights: null });
    expect(await (await send(app, 'GET', '/admin/cities/Bruges/night-cap', undefined, admin.token)).json()).toEqual({
      nights: null,
    });
  });

  it('refuses a cap out of its range with 422, and a body without nights with 400', async () => {
    const app = await start();
    const admin = await administrator(app);
    for (const nights of [0, 366, 1.5]) {
      // A number out of range, or not a whole one, is refused as a rule: 422 (see `checkNightCap`).
      const response = await send(app, 'PUT', '/admin/cities/Bruges/night-cap', { nights }, admin.token);
      expect(response.status).toBe(422);
    }
    expect((await send(app, 'PUT', '/admin/cities/Bruges/night-cap', {}, admin.token)).status).toBe(400);
    expect(await (await send(app, 'GET', '/admin/cities/Bruges/night-cap', undefined, admin.token)).json()).toEqual({
      nights: null,
    });
    for (const nights of [1, 365]) {
      expect(await setCap(app, 'Bruges', nights, admin.token)).toEqual({ nights });
    }
  });

  it('answers 401 to someone signed out and 403 to anyone else, for setting and reading', async () => {
    const app = await start();
    const someone = await traveller(app);
    expect((await send(app, 'PUT', '/admin/cities/Bruges/night-cap', { nights: 10 })).status).toBe(401);
    expect((await send(app, 'GET', '/admin/cities/Bruges/night-cap')).status).toBe(401);
    expect((await send(app, 'PUT', '/admin/cities/Bruges/night-cap', { nights: 10 }, someone.token)).status).toBe(403);
    expect((await send(app, 'GET', '/admin/cities/Bruges/night-cap', undefined, someone.token)).status).toBe(403);
  });

  it('writes each set and lift to the audit log, oldest first, under the city in lower case', async () => {
    const app = await start();
    const admin = await administrator(app);
    await setCap(app, 'Bruges', 10, admin.token);
    await setCap(app, 'BRUGES', null, admin.token);

    const response = await send(app, 'GET', '/admin/audit?subjectId=bruges', undefined, admin.token);
    expect(response.status).toBe(200);
    const entries = (await response.json()) as {
      adminId: string;
      action: string;
      subjectId: string;
      note: string | null;
    }[];
    expect(entries.map(({ action, subjectId, note, adminId }) => ({ action, subjectId, note, adminId }))).toEqual([
      { action: 'city-night-cap-set', subjectId: 'bruges', note: null, adminId: admin.id },
      { action: 'city-night-cap-set', subjectId: 'bruges', note: null, adminId: admin.id },
    ]);
  });
});

describe('the nights a listing takes in a year', () => {
  it('reads them with the cap of its city, to its host, and to the members of its organisation', async () => {
    const app = await start();
    const admin = await administrator(app);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const manager = await traveller(app, 'manager@example.com');
    const viewer = await traveller(app, 'viewer@example.com');
    const created = await send(app, 'POST', '/organisations', { name: 'Canal Stays' }, owner.token);
    const organisationId = ((await created.json()) as { id: string }).id;
    for (const [email, role] of [
      ['manager@example.com', 'manager'],
      ['viewer@example.com', 'viewer'],
    ]) {
      const added = await send(app, 'POST', `/organisations/${organisationId}/members`, { email, role }, owner.token);
      expect(added.status).toBe(201);
    }
    expect(
      (await send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, owner.token)).status,
    ).toBe(200);

    await bookingOf(app, await traveller(app), listingId, ...EIGHT);
    expect(await nightsBooked(app, listingId, NEXT_YEAR, owner.token)).toEqual({
      year: NEXT_YEAR,
      nights: 8,
      cap: null,
    });
    await setCap(app, 'Bruges', 10, admin.token);
    for (const reader of [owner, manager, viewer]) {
      expect(await nightsBooked(app, listingId, NEXT_YEAR, reader.token)).toEqual({
        year: NEXT_YEAR,
        nights: 8,
        cap: 10,
      });
    }
    expect(await nightsBooked(app, listingId, NEXT_YEAR + 1, owner.token)).toEqual({
      year: NEXT_YEAR + 1,
      nights: 0,
      cap: 10,
    });
  });

  it('answers 401 to someone signed out, 403 to a traveller with no standing, 404 for an unknown listing, and 400 for a year not four digits', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const stranger = await traveller(app);
    expect((await send(app, 'GET', `/listings/${listingId}/nights-booked?year=${NEXT_YEAR}`)).status).toBe(401);
    expect(
      (await send(app, 'GET', `/listings/${listingId}/nights-booked?year=${NEXT_YEAR}`, undefined, stranger.token))
        .status,
    ).toBe(403);
    expect(
      (
        await send(
          app,
          'GET',
          `/listings/00000000-0000-0000-0000-000000000000/nights-booked?year=${NEXT_YEAR}`,
          undefined,
          owner.token,
        )
      ).status,
    ).toBe(404);
    expect(
      (await send(app, 'GET', `/listings/${listingId}/nights-booked?year=27`, undefined, owner.token)).status,
    ).toBe(400);
  });

  it('counts a stay across the new year by the year of each night', async () => {
    const app = await start();
    const admin = await administrator(app);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const someone = await traveller(app);
    await setCap(app, 'Bruges', 2, admin.token);

    // 30 and 31 December are nights of this year, 1 January of the next: 2 and 1.
    await bookingOf(app, someone, listingId, `${THIS_YEAR}-12-30`, `${NEXT_YEAR}-01-02`);
    expect((await nightsBooked(app, listingId, THIS_YEAR, owner.token)).nights).toBe(2);
    expect((await nightsBooked(app, listingId, NEXT_YEAR, owner.token)).nights).toBe(1);

    // Three nights in the next year would make 4 there, past the cap of 2: refused. One night makes 2: confirmed.
    const refused = await book(app, someone, listingId, ...THREE);
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({ error: 'NIGHT_CAP' });
    await bookingOf(app, someone, listingId, `${NEXT_YEAR}-03-01`, `${NEXT_YEAR}-03-02`);
    expect((await nightsBooked(app, listingId, NEXT_YEAR, owner.token)).nights).toBe(2);
  });
});

describe('a booking that would pass the cap is refused', () => {
  it('refuses a stay confirmed at once that passes the cap, and confirms one that exactly meets it', async () => {
    const app = await start();
    const admin = await administrator(app);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const someone = await traveller(app);
    await setCap(app, 'bruges', 10, admin.token);

    await bookingOf(app, someone, listingId, ...EIGHT);
    const refused = await book(app, someone, listingId, ...THREE);
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({ error: 'NIGHT_CAP' });
    expect((await nightsBooked(app, listingId, NEXT_YEAR, owner.token)).nights).toBe(8);

    await bookingOf(app, someone, listingId, ...TWO);
    expect((await nightsBooked(app, listingId, NEXT_YEAR, owner.token)).nights).toBe(10);
  });

  it('keeps the cap per listing, so another listing of the city takes its own nights', async () => {
    const app = await start();
    const admin = await administrator(app);
    const owner = await host(app);
    const first = await published(app, owner);
    const second = await published(app, owner);
    const someone = await traveller(app);
    await setCap(app, 'Bruges', 10, admin.token);

    await bookingOf(app, someone, first, ...EIGHT);
    await bookingOf(app, someone, second, `${NEXT_YEAR}-03-01`, `${NEXT_YEAR}-03-11`);
    expect((await nightsBooked(app, second, NEXT_YEAR, owner.token)).nights).toBe(10);
  });

  it('does not refuse a request, and refuses its acceptance while it would pass the cap, which then stays waiting', async () => {
    const app = await start();
    const admin = await administrator(app);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const someone = await traveller(app);
    await setCap(app, 'Bruges', 10, admin.token);
    await bookingOf(app, someone, listingId, ...EIGHT);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, owner.token)).status,
    ).toBe(200);

    const made = await book(app, someone, listingId, ...THREE);
    expect(made.status).toBe(201);
    const requestId = ((await made.json()) as { id: string }).id;

    const accepted = await send(app, 'POST', `/bookings/${requestId}/accept`, undefined, owner.token);
    expect(accepted.status).toBe(422);
    expect(await accepted.json()).toEqual({ error: 'NIGHT_CAP' });
    expect(await statusOf(app, requestId, owner.token)).toBe('requested');

    // Declined, it takes no nights, and a request for the two nights that fit is accepted.
    expect((await send(app, 'POST', `/bookings/${requestId}/decline`, undefined, owner.token)).status).toBe(200);
    const fits = ((await (await book(app, someone, listingId, ...TWO)).json()) as { id: string }).id;
    expect((await send(app, 'POST', `/bookings/${fits}/accept`, undefined, owner.token)).status).toBe(200);
    expect((await nightsBooked(app, listingId, NEXT_YEAR, owner.token)).nights).toBe(10);
  });

  it('refuses a change of dates that would pass the cap, and allows one that fits, the booking’s own old nights left out', async () => {
    const app = await start();
    const admin = await administrator(app);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const someone = await traveller(app);
    await setCap(app, 'Bruges', 10, admin.token);
    await bookingOf(app, someone, listingId, ...EIGHT);
    const second = await bookingOf(app, someone, listingId, ...TWO);

    const change = (checkIn: string, checkOut: string) =>
      send(app, 'POST', `/bookings/${second}/change-dates`, { checkIn, checkOut }, someone.token);
    // Three nights make 11 with the eight of the first booking: refused, and the dates stay as they were.
    const refused = await change(`${NEXT_YEAR}-04-20`, `${NEXT_YEAR}-04-23`);
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({ error: 'NIGHT_CAP' });
    expect((await nightsBooked(app, listingId, NEXT_YEAR, owner.token)).nights).toBe(10);

    // Two nights overlapping its own old ones make 10: its old nights do not count against it.
    expect((await change(`${NEXT_YEAR}-04-11`, `${NEXT_YEAR}-04-13`)).status).toBe(200);
    expect((await nightsBooked(app, listingId, NEXT_YEAR, owner.token)).nights).toBe(10);
  });

  it('counts a change of dates in the year of its new nights, leaving the year it came from', async () => {
    const app = await start();
    const admin = await administrator(app);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const someone = await traveller(app);
    await setCap(app, 'Bruges', 10, admin.token);
    await bookingOf(app, someone, listingId, ...EIGHT);
    const moving = await bookingOf(app, someone, listingId, `${THIS_YEAR}-12-01`, `${THIS_YEAR}-12-03`);

    // Two nights in the next year make 10 there with the eight: confirmed. The two of this year are no longer this year's.
    const moved = await send(
      app,
      'POST',
      `/bookings/${moving}/change-dates`,
      { checkIn: `${NEXT_YEAR}-05-01`, checkOut: `${NEXT_YEAR}-05-03` },
      someone.token,
    );
    expect(moved.status).toBe(200);
    expect((await nightsBooked(app, listingId, THIS_YEAR, owner.token)).nights).toBe(0);
    expect((await nightsBooked(app, listingId, NEXT_YEAR, owner.token)).nights).toBe(10);
  });

  it('keeps a booking confirmed before the cap was set, and refuses what comes after it', async () => {
    const app = await start();
    const admin = await administrator(app);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const someone = await traveller(app);
    const existing = await bookingOf(app, someone, listingId, ...EIGHT);

    await setCap(app, 'Bruges', 5, admin.token);
    expect(await statusOf(app, existing, someone.token)).toBe('confirmed');
    expect(await nightsBooked(app, listingId, NEXT_YEAR, owner.token)).toEqual({
      year: NEXT_YEAR,
      nights: 8,
      cap: 5,
    });
    const refused = await book(app, someone, listingId, `${NEXT_YEAR}-05-01`, `${NEXT_YEAR}-05-02`);
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({ error: 'NIGHT_CAP' });
  });

  it('lets a stay through once the cap is lifted, and frees the nights of a cancelled stay', async () => {
    const app = await start();
    const admin = await administrator(app);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const someone = await traveller(app);
    await setCap(app, 'Bruges', 5, admin.token);
    const refused = await book(app, someone, listingId, ...EIGHT);
    expect(refused.status).toBe(422);

    await setCap(app, 'Bruges', null, admin.token);
    const stay = await bookingOf(app, someone, listingId, ...EIGHT);
    expect((await send(app, 'POST', `/bookings/${stay}/cancel`, undefined, someone.token)).status).toBe(200);
    expect((await nightsBooked(app, listingId, NEXT_YEAR, owner.token)).nights).toBe(0);

    // The cancelled eight do not count: a cap of 10 takes ten nights.
    await setCap(app, 'Bruges', 10, admin.token);
    await bookingOf(app, someone, listingId, `${NEXT_YEAR}-03-01`, `${NEXT_YEAR}-03-11`);
    expect((await nightsBooked(app, listingId, NEXT_YEAR, owner.token)).nights).toBe(10);
  });

  it('refuses one of two acceptances made at once on two servers, and confirms the other', async () => {
    const app = await start();
    const other = await start();
    const admin = await administrator(app);
    const owner = await host(app);
    const listingId = await published(app, owner);
    const someone = await traveller(app);
    await setCap(app, 'Bruges', 10, admin.token);
    await bookingOf(app, someone, listingId, ...EIGHT);
    expect(
      (await send(app, 'PUT', `/listings/${listingId}/booking-mode`, { mode: 'request' }, owner.token)).status,
    ).toBe(200);
    const first = ((await (await book(app, someone, listingId, ...TWO)).json()) as { id: string }).id;
    const second = (
      (await (await book(app, someone, listingId, `${NEXT_YEAR}-04-20`, `${NEXT_YEAR}-04-22`)).json()) as {
        id: string;
      }
    ).id;

    // Each of the two would fit alone, with the eight: together they make 12, so one is confirmed and the other refused.
    const [a, b] = await Promise.all([
      send(app, 'POST', `/bookings/${first}/accept`, undefined, owner.token),
      send(other, 'POST', `/bookings/${second}/accept`, undefined, owner.token),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 422]);
    expect((await nightsBooked(app, listingId, NEXT_YEAR, owner.token)).nights).toBe(10);
  });
});
