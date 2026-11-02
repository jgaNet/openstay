import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  status: string;
  contact?: { email: string };
}

interface Occupancy {
  listingId: string;
  availableNights: number;
  bookedNights: number;
  occupancy: number;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-hosts-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

async function start(options: { bookingRequestTtlSeconds?: number } = {}): Promise<Application> {
  const app = await createApplication({ databasePath: join(directory, 'openstay.db'), ...options });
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

/** A draft listing of the host, which is answered with its id. */
async function draft(app: Application, owner: Account): Promise<string> {
  const response = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** A published listing of the host. */
async function published(app: Application, owner: Account): Promise<string> {
  const id = await draft(app, owner);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** A published listing of the host that holds its requests for a decision (`request` mode). */
async function requestListing(app: Application, owner: Account): Promise<string> {
  const id = await published(app, owner);
  const moded = await send(app, 'PUT', `/listings/${id}/booking-mode`, { mode: 'request' }, owner.token);
  expect(moded.status).toBe(200);
  return id;
}

async function book(app: Application, booker: Account, listingId: string, from: number, to: number): Promise<string> {
  const quoted = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    booker.token,
  );
  expect(quoted.status).toBe(201);
  const { id: quoteId } = (await quoted.json()) as { id: string };
  const booked = await send(app, 'POST', '/bookings', { quoteId }, booker.token);
  expect(booked.status).toBe(201);
  return ((await booked.json()) as { id: string }).id;
}

async function blockNights(app: Application, owner: Account, listingId: string, from: number, to: number) {
  const blocked = await send(
    app,
    'POST',
    `/listings/${listingId}/block`,
    { from: daysFromToday(from), to: daysFromToday(to) },
    owner.token,
  );
  expect(blocked.status).toBe(200);
}

function decline(app: Application, id: string, owner: Account): Promise<Response> {
  return send(app, 'POST', `/bookings/${id}/decline`, undefined, owner.token);
}

function cancel(app: Application, id: string, by: Account): Promise<Response> {
  return send(app, 'POST', `/bookings/${id}/cancel`, undefined, by.token);
}

function bookingsOf(app: Application, viewer: Account, from: number, to: number): Promise<Response> {
  return send(
    app,
    'GET',
    `/hosts/me/bookings?from=${daysFromToday(from)}&to=${daysFromToday(to)}`,
    undefined,
    viewer.token,
  );
}

function occupancyOf(app: Application, viewer: Account, from: number, to: number): Promise<Response> {
  return send(
    app,
    'GET',
    `/hosts/me/occupancy?from=${daysFromToday(from)}&to=${daysFromToday(to)}`,
    undefined,
    viewer.token,
  );
}

describe('the bookings across a host’s listings', () => {
  it('lists the requested and confirmed bookings of all the host’s listings sharing a night with the range, by check-in, listing and booking', async () => {
    const app = await start();
    const owner = await host(app);
    const otherHost = await host(app, 'otherhost@example.com');
    const guest = await traveller(app);
    const instant = await published(app, owner);
    const requests = await requestListing(app, owner);
    const boundaries = await published(app, owner);
    const early = await published(app, owner);
    const cancelled = await published(app, owner);
    const declinedOn = await requestListing(app, owner);
    const elsewhere = await published(app, otherHost);

    const earlier = await book(app, guest, boundaries, 9, 11); // shares night 10 of the range
    const stay = await book(app, guest, instant, 10, 13); // shares nights 10 and 11
    const holding = await book(app, guest, requests, 11, 12); // a request waiting for its host: shares night 11
    await book(app, guest, early, 7, 10); // checks out on the range's first night: shares none
    await book(app, guest, boundaries, 12, 14); // checks in on the range's last night: shares none
    const gone = await book(app, guest, cancelled, 10, 12);
    expect((await cancel(app, gone, guest)).status).toBe(200);
    const refused = await book(app, guest, declinedOn, 10, 12);
    expect((await decline(app, refused, owner)).status).toBe(200);
    await book(app, guest, elsewhere, 10, 12);
    await book(app, guest, instant, 20, 22); // outside the range

    const response = await bookingsOf(app, owner, 10, 12);
    expect(response.status).toBe(200);
    const listed = (await response.json()) as Booking[];
    expect(listed.map(booking => booking.id)).toEqual([earlier, stay, holding]);
    expect(listed.map(booking => booking.status)).toEqual(['confirmed', 'confirmed', 'requested']);
  });

  it('orders the bookings by check-in date, then listing id, then booking id', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const first = await published(app, owner);
    const second = await published(app, owner);
    const bookings = [
      { id: await book(app, guest, first, 30, 32), listingId: first, checkIn: daysFromToday(30) },
      { id: await book(app, guest, second, 30, 33), listingId: second, checkIn: daysFromToday(30) },
      { id: await book(app, guest, second, 25, 26), listingId: second, checkIn: daysFromToday(25) },
    ];
    const expected = [...bookings]
      .sort((a, b) => {
        if (a.checkIn !== b.checkIn) return a.checkIn < b.checkIn ? -1 : 1;
        if (a.listingId !== b.listingId) return a.listingId < b.listingId ? -1 : 1;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      })
      .map(booking => booking.id);

    const listed = (await (await bookingsOf(app, owner, 20, 40)).json()) as Booking[];
    expect(listed.map(booking => booking.id)).toEqual(expected);
  });

  it('shows the other party’s email for a confirmed booking, and none for a request waiting for its host', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app, 'guest@example.com');
    const instant = await published(app, owner);
    const requests = await requestListing(app, owner);
    await book(app, guest, instant, 10, 12);
    await book(app, guest, requests, 10, 12);

    const listed = (await (await bookingsOf(app, owner, 10, 12)).json()) as Booking[];
    const confirmed = listed.find(booking => booking.status === 'confirmed');
    const waiting = listed.find(booking => booking.status === 'requested');
    expect(confirmed?.contact).toEqual({ email: 'guest@example.com' });
    expect(waiting?.contact).toBeUndefined();
  });

  it('leaves out a request whose time for a decision has passed', async () => {
    const app = await start({ bookingRequestTtlSeconds: 2 });
    const owner = await host(app);
    const guest = await traveller(app);
    const requests = await requestListing(app, owner);
    await book(app, guest, requests, 10, 12);
    expect(((await (await bookingsOf(app, owner, 10, 12)).json()) as Booking[]).length).toBe(1);

    await new Promise(resolve => setTimeout(resolve, 2100));
    expect(((await (await bookingsOf(app, owner, 10, 12)).json()) as Booking[]).length).toBe(0);
  });

  it('refuses anyone who is not a host, and anyone not signed in', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    await published(app, owner);

    expect((await bookingsOf(app, guest, 10, 12)).status).toBe(403);
    expect(
      (await send(app, 'GET', `/hosts/me/bookings?from=${daysFromToday(10)}&to=${daysFromToday(12)}`)).status,
    ).toBe(401);
  });

  it('refuses a range that is not a valid query', async () => {
    const app = await start();
    const owner = await host(app);

    expect(
      (await send(app, 'GET', `/hosts/me/bookings?from=${daysFromToday(10)}`, undefined, owner.token)).status,
    ).toBe(400);
    expect((await bookingsOf(app, owner, 12, 10)).status).toBe(400);
    expect(
      (await send(app, 'GET', `/hosts/me/bookings?from=2026-02-30&to=2026-03-01`, undefined, owner.token)).status,
    ).toBe(400);
  });
});

describe('the occupancy of a host’s listings', () => {
  it('lists each listing the host owns whatever its state, by id, and none of anyone else’s', async () => {
    const app = await start();
    const owner = await host(app);
    const otherHost = await host(app, 'otherhost@example.com');
    const listingDraft = await draft(app, owner);
    const listingPublished = await published(app, owner);
    const listingSuspended = await published(app, owner);
    await send(app, 'POST', `/listings/${listingSuspended}/suspend`, undefined, owner.token);
    const listingArchived = await draft(app, owner);
    await send(app, 'POST', `/listings/${listingArchived}/archive`, undefined, owner.token);
    await published(app, otherHost);

    const listed = (await (await occupancyOf(app, owner, 10, 12)).json()) as Occupancy[];
    expect(listed.map(row => row.listingId)).toEqual(
      [listingDraft, listingPublished, listingSuspended, listingArchived].sort(),
    );
    expect(listed.every(row => row.availableNights === 2 && row.bookedNights === 0 && row.occupancy === 0)).toBe(true);
  });

  it('counts the nights not blocked as available, the confirmed nights of the range as booked, and rounds the occupancy down', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    // Six nights in the range, two of them blocked: four can be booked. A confirmed stay takes three of them, and one
    // outside the range takes none. 3 of 4 is 75 per cent.
    const listing = await published(app, owner);
    await blockNights(app, owner, listing, 14, 16);
    await book(app, guest, listing, 10, 13);
    await book(app, guest, listing, 20, 22);

    // Six nights, three blocked: three can be booked, and one of them is booked. 1 of 3 is 33.33…, which rounds to 33.
    const third = await published(app, owner);
    await blockNights(app, owner, third, 13, 16);
    await book(app, guest, third, 10, 11);

    const listed = (await (await occupancyOf(app, owner, 10, 16)).json()) as Occupancy[];
    const byId = new Map(listed.map(row => [row.listingId, row]));
    expect(byId.get(listing)).toEqual({
      listingId: listing,
      availableNights: 4,
      bookedNights: 3,
      occupancy: 75,
    });
    expect(byId.get(third)).toEqual({
      listingId: third,
      availableNights: 3,
      bookedNights: 1,
      occupancy: 33,
    });
  });

  it('takes no night for a request still waiting, a declined request, or a cancelled stay', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const requests = await requestListing(app, owner);
    const waiting = await book(app, guest, requests, 10, 12);
    expect(waiting).toBeDefined();
    const declined = await book(app, guest, requests, 12, 13);
    expect((await decline(app, declined, owner)).status).toBe(200);
    const instant = await published(app, owner);
    const cancelled = await book(app, guest, instant, 10, 13);
    expect((await cancel(app, cancelled, guest)).status).toBe(200);

    const listed = (await (await occupancyOf(app, owner, 10, 13)).json()) as Occupancy[];
    const byId = new Map(listed.map(row => [row.listingId, row]));
    expect(byId.get(requests)).toEqual({ listingId: requests, availableNights: 3, bookedNights: 0, occupancy: 0 });
    expect(byId.get(instant)).toEqual({ listingId: instant, availableNights: 3, bookedNights: 0, occupancy: 0 });
  });

  it('shows an occupancy of 0 when no night can be booked', async () => {
    const app = await start();
    const owner = await host(app);
    const listing = await published(app, owner);
    await blockNights(app, owner, listing, 10, 13);

    const listed = (await (await occupancyOf(app, owner, 10, 13)).json()) as Occupancy[];
    expect(listed).toEqual([{ listingId: listing, availableNights: 0, bookedNights: 0, occupancy: 0 }]);
  });

  it('refuses anyone who is not a host, anyone not signed in, and a range that is not a valid query', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    await published(app, owner);

    expect((await occupancyOf(app, guest, 10, 12)).status).toBe(403);
    expect(
      (await send(app, 'GET', `/hosts/me/occupancy?from=${daysFromToday(10)}&to=${daysFromToday(12)}`)).status,
    ).toBe(401);
    expect((await occupancyOf(app, owner, 12, 12)).status).toBe(400);
  });
});
