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

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-booking-window-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

async function start(): Promise<Application> {
  const app = await createApplication({ databasePath: join(directory, 'openstay.db') });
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
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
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
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

async function listingOf(app: Application, owner: Account): Promise<string> {
  const response = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(response.status).toBe(201);
  const { id } = (await response.json()) as { id: string };
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

function declare(app: Application, id: string, body: unknown, token?: string) {
  return send(app, 'PUT', `/listings/${id}/booking-window`, body, token);
}

async function windowOf(app: Application, id: string, token?: string) {
  const listing = (await (await send(app, 'GET', `/listings/${id}`, undefined, token)).json()) as {
    bookingWindow: unknown;
  };
  return listing.bookingWindow;
}

/** A quote for a stay of two nights starting `days` from today, and the status it was answered with. */
function quoteStarting(app: Application, listingId: string, traveller: Account, days: number) {
  return send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(days), checkOut: daysFromToday(days + 2), guests: 1 },
    traveller.token,
  );
}

/** The ids of the listings a search for a stay starting `days` from today finds in Lisbon. */
async function foundFor(app: Application, days: number): Promise<string[]> {
  const query = new URLSearchParams({
    city: 'Lisbon',
    checkIn: daysFromToday(days),
    checkOut: daysFromToday(days + 2),
    guests: '1',
  });
  const response = await fetch(`${app.address}/${app.apiPrefix}/listings?${query}`);
  expect(response.status).toBe(200);
  return ((await response.json()) as { id: string }[]).map(listing => listing.id);
}

describe('the booking window of a listing', () => {
  it('takes stays with no notice and up to 365 days ahead until the host sets it', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);

    expect(await windowOf(app, id)).toEqual({ minNoticeDays: 0, maxAdvanceDays: 365 });
  });

  it('is set by the host, and read back by anyone who sees the listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);

    const response = await declare(app, id, { minNoticeDays: 3, maxAdvanceDays: 90 }, owner.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ bookingWindow: { minNoticeDays: 3, maxAdvanceDays: 90 } });
    expect(await windowOf(app, id, owner.token)).toEqual({ minNoticeDays: 3, maxAdvanceDays: 90 });
    expect(await windowOf(app, id, traveller.token)).toEqual({ minNoticeDays: 3, maxAdvanceDays: 90 });
    expect(await windowOf(app, id)).toEqual({ minNoticeDays: 3, maxAdvanceDays: 90 });
  });

  it('accepts the edges of both ranges: notice from 0 to 30 days, advance from 1 to 730', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);

    expect((await declare(app, id, { minNoticeDays: 0, maxAdvanceDays: 1 }, owner.token)).status).toBe(200);
    expect((await declare(app, id, { minNoticeDays: 30, maxAdvanceDays: 730 }, owner.token)).status).toBe(200);
    expect((await declare(app, id, { minNoticeDays: 30, maxAdvanceDays: 30 }, owner.token)).status).toBe(200);
  });

  it.each([
    ['a notice above 30 days', { minNoticeDays: 31, maxAdvanceDays: 365 }],
    ['a negative notice', { minNoticeDays: -1, maxAdvanceDays: 365 }],
    ['an advance above 730 days', { minNoticeDays: 0, maxAdvanceDays: 731 }],
    ['an advance of 0 days', { minNoticeDays: 0, maxAdvanceDays: 0 }],
    ['a notice longer than the advance', { minNoticeDays: 10, maxAdvanceDays: 9 }],
  ])('refuses %s with a 422, and changes nothing', async (_, body) => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    expect((await declare(app, id, { minNoticeDays: 2, maxAdvanceDays: 40 }, owner.token)).status).toBe(200);

    expect((await declare(app, id, body, owner.token)).status).toBe(422);
    expect(await windowOf(app, id)).toEqual({ minNoticeDays: 2, maxAdvanceDays: 40 });
  });

  it('refuses days that are not whole numbers as a bad request', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);

    expect((await declare(app, id, { minNoticeDays: 1.5, maxAdvanceDays: 40 }, owner.token)).status).toBe(400);
    expect((await declare(app, id, { minNoticeDays: 1 }, owner.token)).status).toBe(400);
  });

  it('is changed only by the host of the listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);

    expect((await declare(app, id, { minNoticeDays: 2, maxAdvanceDays: 40 })).status).toBe(401);
    expect((await declare(app, id, { minNoticeDays: 2, maxAdvanceDays: 40 }, traveller.token)).status).toBe(403);
    expect((await declare(app, id, { minNoticeDays: 2, maxAdvanceDays: 40 }, other.token)).status).toBe(403);
    expect(await windowOf(app, id)).toEqual({ minNoticeDays: 0, maxAdvanceDays: 365 });
  });

  it('is not changed on an archived listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    expect((await send(app, 'POST', `/listings/${id}/archive`, undefined, owner.token)).status).toBe(200);

    expect((await declare(app, id, { minNoticeDays: 2, maxAdvanceDays: 40 }, owner.token)).status).toBe(409);
  });
});

describe('a quote against the booking window', () => {
  it('is refused for a stay that starts with less notice than the listing takes', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    await declare(app, id, { minNoticeDays: 3, maxAdvanceDays: 90 }, owner.token);

    expect((await quoteStarting(app, id, traveller, 2)).status).toBe(422);
    expect((await quoteStarting(app, id, traveller, 3)).status).toBe(201);
  });

  it('is refused for a stay that starts further ahead than the listing takes, and allowed on the last day', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    await declare(app, id, { minNoticeDays: 0, maxAdvanceDays: 20 }, owner.token);

    expect((await quoteStarting(app, id, traveller, 21)).status).toBe(422);
    expect((await quoteStarting(app, id, traveller, 20)).status).toBe(201);
  });

  it('allows a stay starting today when no notice is needed, and refuses one with a year and a day to wait by default', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);

    expect((await quoteStarting(app, id, traveller, 0)).status).toBe(201);
    expect((await quoteStarting(app, id, traveller, 365)).status).toBe(201);
    expect((await quoteStarting(app, id, traveller, 366)).status).toBe(422);
  });

  it('is refused with the window it is outside of, and nothing is booked', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    await declare(app, id, { minNoticeDays: 5, maxAdvanceDays: 10 }, owner.token);

    const response = await quoteStarting(app, id, traveller, 11);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      message: expect.stringContaining('from 5 to 10 days from today, not 11'),
    });
  });
});

describe('a search against the booking window', () => {
  it('does not find a listing for a stay with less notice or further ahead than it takes', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { minNoticeDays: 3, maxAdvanceDays: 20 }, owner.token);

    expect(await foundFor(app, 2)).toEqual([]);
    expect(await foundFor(app, 21)).toEqual([]);
    expect(await foundFor(app, 3)).toEqual([id]);
    expect(await foundFor(app, 20)).toEqual([id]);
  });

  it('still finds the listing for a search without dates, whatever its window', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { minNoticeDays: 30, maxAdvanceDays: 31 }, owner.token);

    const response = await fetch(`${app.address}/${app.apiPrefix}/listings?city=Lisbon&guests=1`);
    expect(((await response.json()) as { id: string }[]).map(listing => listing.id)).toEqual([id]);
  });
});
