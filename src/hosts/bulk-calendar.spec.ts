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

interface CalendarDay {
  date: string;
  available: boolean;
}

interface NightPrice {
  date: string;
  nightlyPrice: number;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-bulk-calendar-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

async function start(databasePath = join(directory, 'openstay.db')): Promise<Application> {
  const app = await createApplication({ databasePath });
  await app.start(0);
  started.push(app);
  return app;
}

function send(app: Application, method: string, path: string, body?: unknown, token?: string, headers = {}) {
  const allHeaders: Record<string, string> = { ...headers };
  if (body !== undefined) allHeaders['content-type'] = 'application/json';
  if (token !== undefined) allHeaders.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers: allHeaders,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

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

async function createListing(app: Application, owner: Account): Promise<string> {
  const response = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** A published listing of the host. */
async function published(app: Application, owner: Account): Promise<string> {
  const id = await createListing(app, owner);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** A listing of the host, published and then archived. */
async function archived(app: Application, owner: Account): Promise<string> {
  const id = await published(app, owner);
  expect((await send(app, 'POST', `/listings/${id}/archive`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Blocks nights `from` up to `to` (day offsets from today) on each listing named, as the host. */
function blockAll(app: Application, owner: Account, listingIds: string[], from = 10, to = 13, token = owner.token) {
  return send(app, 'POST', '/hosts/me/block', { listingIds, from: daysFromToday(from), to: daysFromToday(to) }, token);
}

function seasonAll(
  app: Application,
  owner: Account,
  listingIds: string[],
  body: { from?: number; to?: number; nightlyPrice: number },
  token = owner.token,
) {
  return send(
    app,
    'POST',
    '/hosts/me/seasonal-prices',
    {
      listingIds,
      from: daysFromToday(body.from ?? 10),
      to: daysFromToday(body.to ?? 13),
      nightlyPrice: body.nightlyPrice,
    },
    token,
  );
}

async function calendarOf(app: Application, id: string, from = 10, to = 13): Promise<CalendarDay[]> {
  const response = await send(
    app,
    'GET',
    `/listings/${id}/calendar?from=${daysFromToday(from)}&to=${daysFromToday(to)}`,
    undefined,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as CalendarDay[];
}

async function pricesOf(app: Application, id: string, from = 10, to = 13): Promise<NightPrice[]> {
  const response = await send(app, 'GET', `/listings/${id}/prices?from=${daysFromToday(from)}&to=${daysFromToday(to)}`);
  expect(response.status).toBe(200);
  return (await response.json()) as NightPrice[];
}

/** Each night of the range, as the calendar gives it, with the nights in `blocked` not available. */
function calendar(from: number, to: number, blocked: number[] = []): CalendarDay[] {
  const days: CalendarDay[] = [];
  for (let night = from; night < to; night++) {
    days.push({ date: daysFromToday(night), available: !blocked.includes(night) });
  }
  return days;
}

/** The nights of a range, each at `nightlyPrice`, except those in `seasons` (day offset to price). */
function nights(from: number, to: number, nightlyPrice: number, seasons: Record<number, number> = {}): NightPrice[] {
  const result: NightPrice[] = [];
  for (let night = from; night < to; night++) {
    result.push({ date: daysFromToday(night), nightlyPrice: seasons[night] ?? nightlyPrice });
  }
  return result;
}

async function quoteOf(app: Application, asker: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const response = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    asker.token,
  );
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

function book(app: Application, booker: Account, quoteId: string): Promise<Response> {
  return send(app, 'POST', '/bookings', { quoteId }, booker.token);
}

function hold(app: Application, holder: Account, listingId: string, from = 10, to = 13): Promise<Response> {
  return send(
    app,
    'POST',
    '/holds',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    holder.token,
  );
}

describe('blocking several listings at once', () => {
  it('blocks the range on each listing named, and answers each listing’s calendar in the order named', async () => {
    const app = await start();
    const owner = await host(app);
    const first = await published(app, owner);
    const second = await published(app, owner);

    const response = await blockAll(app, owner, [second, first]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      { listingId: second, calendar: calendar(10, 13, [10, 11, 12]) },
      { listingId: first, calendar: calendar(10, 13, [10, 11, 12]) },
    ]);
    expect(await calendarOf(app, first)).toEqual(calendar(10, 13, [10, 11, 12]));
    expect(await calendarOf(app, second)).toEqual(calendar(10, 13, [10, 11, 12]));
  });

  it('leaves the host’s other listings, and the night `to` names, as they were', async () => {
    const app = await start();
    const owner = await host(app);
    const named = await published(app, owner);
    const other = await published(app, owner);

    expect((await blockAll(app, owner, [named])).status).toBe(200);
    expect(await calendarOf(app, other)).toEqual(calendar(10, 13));
    expect(await calendarOf(app, named, 13, 14)).toEqual(calendar(13, 14));
  });

  it('nobody can book a night blocked on any of the listings', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const first = await published(app, owner);
    const second = await published(app, owner);
    expect((await blockAll(app, owner, [first, second])).status).toBe(200);

    const quoted = await send(
      app,
      'POST',
      '/quotes',
      { listingId: second, checkIn: daysFromToday(10), checkOut: daysFromToday(13), guests: 2 },
      guest.token,
    );
    expect(quoted.status).toBe(409);
  });

  it('changes nothing for a night already blocked, and blocks the rest of the range', async () => {
    const app = await start();
    const owner = await host(app);
    const first = await published(app, owner);
    const second = await published(app, owner);
    expect(
      (
        await send(
          app,
          'POST',
          `/listings/${first}/block`,
          { from: daysFromToday(10), to: daysFromToday(11) },
          owner.token,
        )
      ).status,
    ).toBe(200);

    expect((await blockAll(app, owner, [first, second])).status).toBe(200);
    expect(await calendarOf(app, first)).toEqual(calendar(10, 13, [10, 11, 12]));
    expect(await calendarOf(app, second)).toEqual(calendar(10, 13, [10, 11, 12]));
  });

  it('is all or nothing: a booked night on one listing blocks none of them', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const free = await published(app, owner);
    const booked = await published(app, owner);
    expect((await book(app, guest, await quoteOf(app, guest, booked, 11, 12))).status).toBe(201);

    const response = await blockAll(app, owner, [free, booked]);
    expect(response.status).toBe(409);
    expect(await calendarOf(app, free)).toEqual(calendar(10, 13));
  });

  it('is all or nothing: a night held by a traveller blocks none of them', async () => {
    const app = await start();
    const owner = await host(app);
    const holder = await traveller(app);
    const free = await published(app, owner);
    const held = await published(app, owner);
    expect((await hold(app, holder, held, 12, 13)).status).toBe(201);

    expect((await blockAll(app, owner, [free, held])).status).toBe(409);
    expect(await calendarOf(app, free)).toEqual(calendar(10, 13));
  });

  it('is all or nothing: a night of a request waiting for the host blocks none of them', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const free = await published(app, owner);
    const requested = await published(app, owner);
    expect(
      (await send(app, 'PUT', `/listings/${requested}/booking-mode`, { mode: 'request' }, owner.token)).status,
    ).toBe(200);
    expect((await book(app, guest, await quoteOf(app, guest, requested, 10, 11))).status).toBe(201);

    expect((await blockAll(app, owner, [free, requested])).status).toBe(409);
    expect(await calendarOf(app, free)).toEqual(calendar(10, 13));
  });

  it('is all or nothing: an archived listing blocks none of them', async () => {
    const app = await start();
    const owner = await host(app);
    const free = await published(app, owner);
    const gone = await archived(app, owner);

    expect((await blockAll(app, owner, [free, gone])).status).toBe(409);
    expect(await calendarOf(app, free)).toEqual(calendar(10, 13));
  });

  it('is all or nothing: a listing of another host blocks none of them, and the caller is refused', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other@example.com');
    const mine = await published(app, owner);
    const theirs = await published(app, other);

    const response = await blockAll(app, owner, [mine, theirs]);
    expect(response.status).toBe(403);
    expect(await calendarOf(app, mine)).toEqual(calendar(10, 13));
    expect(await calendarOf(app, theirs)).toEqual(calendar(10, 13));
  });

  it('is all or nothing: a listing that does not exist blocks none of them', async () => {
    const app = await start();
    const owner = await host(app);
    const mine = await published(app, owner);

    const response = await blockAll(app, owner, [mine, '00000000-0000-4000-8000-000000000000']);
    expect(response.status).toBe(404);
    expect(await calendarOf(app, mine)).toEqual(calendar(10, 13));
  });

  it('refuses a bulk change that names no listing, one twice, or more than the most it takes, and changes nothing', async () => {
    const app = await start();
    const owner = await host(app);
    const mine = await published(app, owner);
    const tooMany = Array.from({ length: 101 }, (_, i) => `listing-${i}`);

    expect((await blockAll(app, owner, [])).status).toBe(422);
    expect((await blockAll(app, owner, [mine, mine])).status).toBe(422);
    expect((await blockAll(app, owner, tooMany)).status).toBe(422);
    expect(await calendarOf(app, mine)).toEqual(calendar(10, 13));
  });

  it('refuses a range that is not valid, and a listing named that is not a string', async () => {
    const app = await start();
    const owner = await host(app);
    const mine = await published(app, owner);

    expect(
      (
        await send(
          app,
          'POST',
          '/hosts/me/block',
          { listingIds: [mine], from: daysFromToday(12), to: daysFromToday(10) },
          owner.token,
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await send(
          app,
          'POST',
          '/hosts/me/block',
          { listingIds: [7], from: daysFromToday(10), to: daysFromToday(12) },
          owner.token,
        )
      ).status,
    ).toBe(400);
    expect(await calendarOf(app, mine)).toEqual(calendar(10, 13));
  });

  it('refuses anyone who is not a host, and anyone not signed in, changing nothing', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const mine = await published(app, owner);

    expect((await blockAll(app, owner, [mine], 10, 13, guest.token)).status).toBe(403);
    expect((await blockAll(app, owner, [mine], 10, 13, 'not-a-token')).status).toBe(401);
    expect(
      (
        await send(app, 'POST', '/hosts/me/block', {
          listingIds: [mine],
          from: daysFromToday(10),
          to: daysFromToday(13),
        })
      ).status,
    ).toBe(401);
    expect(await calendarOf(app, mine)).toEqual(calendar(10, 13));
  });

  it('never blocks both a booking and a bulk block made at the same moment on the same nights', async () => {
    const first = await start();
    const second = await start(join(directory, 'openstay.db'));
    const owner = await host(first);
    const guest = await traveller(first);
    const listings = [await published(first, owner), await published(first, owner)];

    // Each round asks for its own nights: a booking on the first listing against a bulk block over both.
    for (let round = 0; round < 4; round++) {
      const from = 10 + round * 4;
      const to = from + 3;
      const quoteId = await quoteOf(first, guest, listings[0], from, to);

      const [booked, blocked] = await Promise.all([
        book(second, guest, quoteId),
        send(
          first,
          'POST',
          '/hosts/me/block',
          { listingIds: listings, from: daysFromToday(from), to: daysFromToday(to) },
          owner.token,
        ),
      ]);

      const bookedNow = booked.status === 201;
      const blockedNow = blocked.status === 200;
      expect(bookedNow !== blockedNow).toBe(true);
      // Whichever won, the first listing's nights are taken (booked or blocked); the second's are taken only by a block.
      const unavailable = async (id: string) =>
        (await calendarOf(first, id, from, to)).filter(day => !day.available).length;
      expect(await unavailable(listings[0])).toBe(3);
      expect(await unavailable(listings[1])).toBe(bookedNow ? 0 : 3);
    }
  });
});

describe('setting a season on several listings at once', () => {
  it('sets the nightly price of each night on each listing named, and answers each listing’s prices in the order named', async () => {
    const app = await start();
    const owner = await host(app);
    const first = await published(app, owner);
    const second = await published(app, owner);

    const response = await seasonAll(app, owner, [second, first], { nightlyPrice: 20000 });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      { listingId: second, prices: nights(10, 13, 20000) },
      { listingId: first, prices: nights(10, 13, 20000) },
    ]);
    expect(await pricesOf(app, first)).toEqual(nights(10, 13, 20000));
    expect(await pricesOf(app, second)).toEqual(nights(10, 13, 20000));
  });

  it('keeps each listing’s nightly price for the nights no season sets, and leaves the host’s other listings alone', async () => {
    const app = await start();
    const owner = await host(app);
    const named = await published(app, owner);
    const other = await published(app, owner);

    await seasonAll(app, owner, [named], { from: 11, to: 12, nightlyPrice: 30000 });
    expect(await pricesOf(app, named)).toEqual(nights(10, 13, 12000, { 11: 30000 }));
    expect(await pricesOf(app, other)).toEqual(nights(10, 13, 12000));
  });

  it('replaces an earlier season on the nights the two share, on each listing', async () => {
    const app = await start();
    const owner = await host(app);
    const first = await published(app, owner);
    const second = await published(app, owner);
    await seasonAll(app, owner, [first, second], { from: 10, to: 13, nightlyPrice: 20000 });

    await seasonAll(app, owner, [first, second], { from: 11, to: 12, nightlyPrice: 35000 });
    expect(await pricesOf(app, first)).toEqual(nights(10, 13, 20000, { 11: 35000 }));
    expect(await pricesOf(app, second)).toEqual(nights(10, 13, 20000, { 11: 35000 }));
  });

  it('is all or nothing: an archived listing, or another host’s, sets no season on any of them', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other@example.com');
    const mine = await published(app, owner);
    const gone = await archived(app, owner);
    const theirs = await published(app, other);

    expect((await seasonAll(app, owner, [mine, gone], { nightlyPrice: 20000 })).status).toBe(409);
    expect((await seasonAll(app, owner, [mine, theirs], { nightlyPrice: 20000 })).status).toBe(403);
    expect(
      (await seasonAll(app, owner, [mine, '00000000-0000-4000-8000-000000000000'], { nightlyPrice: 20000 })).status,
    ).toBe(404);
    expect(await pricesOf(app, mine)).toEqual(nights(10, 13, 12000));
    expect(await pricesOf(app, theirs)).toEqual(nights(10, 13, 12000));
  });

  it('refuses a price below the least a night may cost, a range not valid, or a listing named twice, changing nothing', async () => {
    const app = await start();
    const owner = await host(app);
    const mine = await published(app, owner);

    expect((await seasonAll(app, owner, [mine], { nightlyPrice: 99 })).status).toBe(422);
    expect((await seasonAll(app, owner, [mine], { from: 13, to: 10, nightlyPrice: 20000 })).status).toBe(422);
    expect((await seasonAll(app, owner, [mine, mine], { nightlyPrice: 20000 })).status).toBe(422);
    expect(await pricesOf(app, mine)).toEqual(nights(10, 13, 12000));
  });

  it('refuses anyone who is not a host, and anyone not signed in', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const mine = await published(app, owner);

    expect((await seasonAll(app, owner, [mine], { nightlyPrice: 20000 }, guest.token)).status).toBe(403);
    expect(
      (
        await send(app, 'POST', '/hosts/me/seasonal-prices', {
          listingIds: [mine],
          from: daysFromToday(10),
          to: daysFromToday(13),
          nightlyPrice: 20000,
        })
      ).status,
    ).toBe(401);
    expect(await pricesOf(app, mine)).toEqual(nights(10, 13, 12000));
  });
});
