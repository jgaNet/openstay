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

interface HoldBody {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  expiresAt: string;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-holds-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

async function start(options: { holdTtlSeconds?: number } = {}): Promise<Application> {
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

/** A listing of the host, published. */
async function published(app: Application, owner: Account): Promise<string> {
  const id = await draft(app, owner);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** A listing of the host, not yet published. */
async function draft(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

/** Asks for a quote of the stay from `from` to `to`, nights from now, for two guests. */
function ask(app: Application, asker: Account, listingId: string, from = 10, to = 13): Promise<Response> {
  return send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(from), checkOut: daysFromToday(to), guests: 2 },
    asker.token,
  );
}

async function quoteOf(app: Application, asker: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const response = await ask(app, asker, listingId, from, to);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

function book(app: Application, asker: Account, quoteId: string): Promise<Response> {
  return send(app, 'POST', '/bookings', { quoteId }, asker.token);
}

/** Asks for a quote of the stay and books it, answering the booking's response. */
async function bookStay(app: Application, asker: Account, listingId: string, from = 10, to = 13): Promise<Response> {
  return book(app, asker, await quoteOf(app, asker, listingId, from, to));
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

async function holdOf(app: Application, holder: Account, listingId: string, from = 10, to = 13): Promise<string> {
  const response = await hold(app, holder, listingId, from, to);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function myHolds(app: Application, holder: Account): Promise<HoldBody[]> {
  const response = await send(app, 'GET', '/holds/mine', undefined, holder.token);
  expect(response.status).toBe(200);
  return (await response.json()) as HoldBody[];
}

async function release(app: Application, holder: Account, id: string): Promise<Response> {
  return send(app, 'POST', `/holds/${id}/release`, undefined, holder.token);
}

async function calendarOf(app: Application, listingId: string, from = 10, to = 13): Promise<boolean[]> {
  const response = await send(
    app,
    'GET',
    `/listings/${listingId}/calendar?from=${daysFromToday(from)}&to=${daysFromToday(to)}`,
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { available: boolean }[]).map(day => day.available);
}

async function searchFinds(app: Application, listingId: string, from = 10, to = 13): Promise<boolean> {
  const response = await send(
    app,
    'GET',
    `/listings?city=Lisbon&guests=2&checkIn=${daysFromToday(from)}&checkOut=${daysFromToday(to)}`,
  );
  return ((await response.json()) as { id: string }[]).some(found => found.id === listingId);
}

async function block(app: Application, owner: Account, listingId: string, from: number, to: number) {
  return send(
    app,
    'POST',
    `/listings/${listingId}/block`,
    { from: daysFromToday(from), to: daysFromToday(to) },
    owner.token,
  );
}

async function messageOf(response: Response): Promise<string> {
  return ((await response.json()) as { message: string }).message;
}

describe('holding a stay', () => {
  it('is made for a stay of a published listing, answers its id, and is listed for its traveller only, running 15 minutes', async () => {
    const app = await start();
    const owner = await host(app);
    const holder = await traveller(app, 'holder@example.com');
    const other = await traveller(app, 'other@example.com');
    const listingId = await published(app, owner);

    const id = await holdOf(app, holder, listingId);

    expect(await myHolds(app, holder)).toEqual([
      {
        id,
        listingId,
        checkIn: daysFromToday(10),
        checkOut: daysFromToday(13),
        guests: 2,
        expiresAt: expect.any(String),
      },
    ]);
    expect(await myHolds(app, other)).toEqual([]);
    const { expiresAt } = (await myHolds(app, holder))[0];
    const remaining = Date.parse(expiresAt) - Date.now();
    expect(remaining).toBeGreaterThan(890_000);
    expect(remaining).toBeLessThanOrEqual(900_000);
  });

  it('is refused without a signed-in account', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);

    const response = await send(app, 'POST', '/holds', {
      listingId,
      checkIn: daysFromToday(10),
      checkOut: daysFromToday(13),
      guests: 2,
    });

    expect(response.status).toBe(401);
  });

  it('is refused for whatever a quote would refuse', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const other = await traveller(app, 'other@example.com');
    const listingId = await published(app, owner);
    const unpublished = await draft(app, owner);

    expect((await hold(app, guest, unpublished)).status).toBe(404);
    expect((await hold(app, owner, listingId)).status).toBe(403);
    const tooMany = await send(
      app,
      'POST',
      '/holds',
      { listingId, checkIn: daysFromToday(10), checkOut: daysFromToday(13), guests: 3 },
      guest.token,
    );
    expect(tooMany.status).toBe(422);
    const past = await send(
      app,
      'POST',
      '/holds',
      { listingId, checkIn: daysFromToday(-1), checkOut: daysFromToday(2), guests: 2 },
      guest.token,
    );
    expect(past.status).toBe(422);
    expect((await bookStay(app, other, listingId, 20, 22)).status).toBe(201);
    const booked = await hold(app, guest, listingId, 21, 23);
    expect(booked.status).toBe(409);
    expect(await messageOf(booked)).toBe('one of the nights cannot be booked');
    expect(await myHolds(app, guest)).toEqual([]);
  });

  it('takes its nights from everyone else: a quote, a booking made from an earlier quote, another hold, and a block are refused', async () => {
    const app = await start();
    const owner = await host(app);
    const holder = await traveller(app, 'holder@example.com');
    const other = await traveller(app, 'other@example.com');
    const listingId = await published(app, owner);
    const earlier = await quoteOf(app, other, listingId, 10, 13);
    await holdOf(app, holder, listingId, 10, 13);

    expect((await ask(app, other, listingId, 10, 13)).status).toBe(409);
    const booked = await book(app, other, earlier);
    expect(booked.status).toBe(409);
    expect(await messageOf(booked)).toBe('one of the nights is no longer available');
    expect((await hold(app, other, listingId, 11, 12)).status).toBe(409);
    expect((await block(app, owner, listingId, 11, 12)).status).toBe(409);
    expect((await hold(app, holder, listingId, 12, 14)).status).toBe(409);
  });

  it('shows its nights as taken on the calendar and leaves the listing out of a search, whoever asks', async () => {
    const app = await start();
    const owner = await host(app);
    const holder = await traveller(app);
    const listingId = await published(app, owner);
    expect(await calendarOf(app, listingId)).toEqual([true, true, true]);
    expect(await searchFinds(app, listingId)).toBe(true);

    await holdOf(app, holder, listingId, 10, 13);

    expect(await calendarOf(app, listingId)).toEqual([false, false, false]);
    expect(await searchFinds(app, listingId)).toBe(false);
  });

  it('lets its own traveller quote and book the nights it holds, and the booking uses the hold up', async () => {
    const app = await start();
    const owner = await host(app);
    const holder = await traveller(app);
    const listingId = await published(app, owner);
    const id = await holdOf(app, holder, listingId, 10, 13);

    const booked = await bookStay(app, holder, listingId, 10, 13);

    expect(booked.status).toBe(201);
    expect(await myHolds(app, holder)).toEqual([]);
    expect(await calendarOf(app, listingId)).toEqual([false, false, false]);
    expect((await release(app, holder, id)).status).toBe(404);
  });

  it('keeps a quote given before the hold valid for its own traveller', async () => {
    const app = await start();
    const owner = await host(app);
    const holder = await traveller(app);
    const listingId = await published(app, owner);
    const earlier = await quoteOf(app, holder, listingId, 10, 13);
    await holdOf(app, holder, listingId, 10, 13);

    expect((await book(app, holder, earlier)).status).toBe(201);
  });

  it('is used up only by a stay that shares one of its nights', async () => {
    const app = await start();
    const owner = await host(app);
    const holder = await traveller(app);
    const listingId = await published(app, owner);
    await holdOf(app, holder, listingId, 10, 13);

    // Nights 13 and 14, and nights 8 and 9: neither shares a night with the hold's nights 10, 11 and 12.
    expect((await bookStay(app, holder, listingId, 13, 15)).status).toBe(201);
    expect((await bookStay(app, holder, listingId, 8, 10)).status).toBe(201);
    expect(await myHolds(app, holder)).toHaveLength(1);

    // Night 12 is one of the hold's nights, so this stay uses the hold up.
    expect((await bookStay(app, holder, listingId, 12, 13)).status).toBe(201);
    expect(await myHolds(app, holder)).toEqual([]);
  });

  it('is used up when its traveller changes a booking to dates that share its nights', async () => {
    const app = await start();
    const owner = await host(app);
    const holder = await traveller(app);
    const listingId = await published(app, owner);
    const booked = await bookStay(app, holder, listingId, 30, 32);
    const { id } = (await booked.json()) as { id: string };
    await holdOf(app, holder, listingId, 10, 13);

    const changed = await send(
      app,
      'POST',
      `/bookings/${id}/change-dates`,
      { checkIn: daysFromToday(11), checkOut: daysFromToday(14) },
      holder.token,
    );

    expect(changed.status).toBe(200);
    expect(await myHolds(app, holder)).toEqual([]);
  });

  it('cannot hold a night the traveller already holds', async () => {
    const app = await start();
    const owner = await host(app);
    const holder = await traveller(app);
    const listingId = await published(app, owner);
    await holdOf(app, holder, listingId, 10, 13);

    const again = await hold(app, holder, listingId, 11, 12);

    expect(again.status).toBe(409);
    expect(await myHolds(app, holder)).toHaveLength(1);
  });

  it('cannot be blocked by the host while it lasts, and can be once released', async () => {
    const app = await start();
    const owner = await host(app);
    const holder = await traveller(app);
    const listingId = await published(app, owner);
    const id = await holdOf(app, holder, listingId, 10, 13);

    const refused = await block(app, owner, listingId, 11, 12);
    expect(refused.status).toBe(409);
    expect(await messageOf(refused)).toBe('a held night cannot be blocked');

    expect((await release(app, holder, id)).status).toBe(200);
    expect((await block(app, owner, listingId, 11, 12)).status).toBe(200);
  });
});

describe('releasing a hold', () => {
  it('is done by its traveller, which frees its nights at once', async () => {
    const app = await start();
    const owner = await host(app);
    const holder = await traveller(app, 'holder@example.com');
    const other = await traveller(app, 'other@example.com');
    const listingId = await published(app, owner);
    const id = await holdOf(app, holder, listingId, 10, 13);

    const byOther = await release(app, other, id);
    expect(byOther.status).toBe(404);
    expect(await calendarOf(app, listingId)).toEqual([false, false, false]);

    const released = await release(app, holder, id);
    expect(released.status).toBe(200);
    expect(await released.json()).toEqual({ id });
    expect(await myHolds(app, holder)).toEqual([]);
    expect(await calendarOf(app, listingId)).toEqual([true, true, true]);
    expect((await bookStay(app, other, listingId, 10, 13)).status).toBe(201);
  });

  it('is refused for a hold that has already ended', async () => {
    const app = await start();
    const owner = await host(app);
    const holder = await traveller(app);
    const listingId = await published(app, owner);
    const id = await holdOf(app, holder, listingId, 10, 13);

    expect((await release(app, holder, id)).status).toBe(200);
    expect((await release(app, holder, id)).status).toBe(404);
    expect((await release(app, holder, 'no-such-hold')).status).toBe(404);
  });
});

describe('a hold ends', () => {
  it('when its time has passed, and its nights are then free at once', async () => {
    const app = await start({ holdTtlSeconds: 1 });
    const owner = await host(app);
    const holder = await traveller(app, 'holder@example.com');
    const other = await traveller(app, 'other@example.com');
    const listingId = await published(app, owner);
    await holdOf(app, holder, listingId, 10, 13);
    expect((await ask(app, other, listingId, 10, 13)).status).toBe(409);

    await new Promise(resolve => setTimeout(resolve, 1100));

    expect(await myHolds(app, holder)).toEqual([]);
    expect(await calendarOf(app, listingId)).toEqual([true, true, true]);
    expect(await searchFinds(app, listingId)).toBe(true);
    expect((await bookStay(app, other, listingId, 10, 13)).status).toBe(201);
  });

  it('refuses a configured hold time that is not a whole number of seconds, at least 1', async () => {
    await expect(
      createApplication({ databasePath: join(directory, 'openstay.db'), holdTtlSeconds: 1.5 }),
    ).rejects.toThrow('HOLD_TTL_SECONDS is a whole number of seconds, at least 1');
  });
});

describe('a traveller holds at most three stays', () => {
  it('and a fourth is refused until one of the three ends', async () => {
    const app = await start();
    const owner = await host(app);
    const holder = await traveller(app);
    const listingId = await published(app, owner);
    const first = await holdOf(app, holder, listingId, 10, 11);
    await holdOf(app, holder, listingId, 12, 13);
    await holdOf(app, holder, listingId, 14, 15);

    const fourth = await hold(app, holder, listingId, 16, 17);
    expect(fourth.status).toBe(409);
    expect(await messageOf(fourth)).toBe('a traveller holds at most 3 stays at a time');
    expect(await myHolds(app, holder)).toHaveLength(3);

    expect((await release(app, holder, first)).status).toBe(200);
    expect((await hold(app, holder, listingId, 16, 17)).status).toBe(201);
  });

  it('does not count the holds of another traveller', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    for (let index = 0; index < 3; index += 1) {
      const holder = await traveller(app, `holder${index}@example.com`);
      await holdOf(app, holder, listingId, 10 + index * 2, 11 + index * 2);
    }
    const fourth = await traveller(app, 'fourth@example.com');

    expect((await hold(app, fourth, listingId, 16, 17)).status).toBe(201);
  });
});
