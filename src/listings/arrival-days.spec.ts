import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication, Application } from '../app';
import { checkArrivalDays, dayNameOf } from './arrival-days';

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
const EVERY_DAY = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

/** The weekdays as `Date.getUTCDay` counts them: 0 is Sunday, 1 Monday, and so on to 6 Saturday. */
const MONDAY = 1;
const SATURDAY = 6;

interface Account {
  id: string;
  token: string;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-arrival-days-'));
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

/** The first date at least `from` days after today, in UTC, that falls on `weekday`. */
function nextOn(weekday: number, from = 1): string {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  let time = today + from * DAY_MS;
  while (new Date(time).getUTCDay() !== weekday) {
    time += DAY_MS;
  }
  return new Date(time).toISOString().slice(0, 10);
}

/** The date `days` after the `YYYY-MM-DD` date `text`, as `YYYY-MM-DD`. */
function after(text: string, days: number): string {
  return new Date(Date.parse(`${text}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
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
  return send(app, 'PUT', `/listings/${id}/arrival-days`, body, token);
}

async function daysOf(app: Application, id: string, token?: string) {
  const listing = (await (await send(app, 'GET', `/listings/${id}`, undefined, token)).json()) as {
    arrivalDays: unknown;
  };
  return listing.arrivalDays;
}

/** A quote for a stay from `checkIn` to `checkOut`, and the status it was answered with. */
function quote(app: Application, listingId: string, traveller: Account, checkIn: string, checkOut: string) {
  return send(app, 'POST', '/quotes', { listingId, checkIn, checkOut, guests: 1 }, traveller.token);
}

/** The ids of the listings a search for a stay in Lisbon finds, or every listing it finds when no stay is given. */
async function foundFor(app: Application, stay?: { checkIn: string; checkOut: string }): Promise<string[]> {
  const query = new URLSearchParams({ city: 'Lisbon', guests: '1', ...stay });
  const response = await fetch(`${app.address}/${app.apiPrefix}/listings?${query}`);
  expect(response.status).toBe(200);
  return ((await response.json()) as { id: string }[]).map(listing => listing.id);
}

describe('the days a listing takes stays on', () => {
  it('takes every day for a check-in and a check-out until the host sets them', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);

    expect(await daysOf(app, id)).toEqual({ checkInDays: EVERY_DAY, checkOutDays: EVERY_DAY });
  });

  it('is set by the host, and read back in the order monday to sunday whatever order it was sent in', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);

    const response = await declare(
      app,
      id,
      { checkInDays: ['saturday', 'monday'], checkOutDays: ['sunday', 'friday', 'monday'] },
      owner.token,
    );
    expect(response.status).toBe(200);
    const expected = { checkInDays: ['monday', 'saturday'], checkOutDays: ['monday', 'friday', 'sunday'] };
    expect(await response.json()).toMatchObject({ arrivalDays: expected });
    expect(await daysOf(app, id, owner.token)).toEqual(expected);
    expect(await daysOf(app, id, traveller.token)).toEqual(expected);
  });

  it('refuses a day outside the seven, an empty list, or a day named twice, and changes nothing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    const before = await daysOf(app, id);

    const refused = [
      { checkInDays: ['funday'], checkOutDays: EVERY_DAY },
      { checkInDays: EVERY_DAY, checkOutDays: ['Saturday'] },
      { checkInDays: [], checkOutDays: EVERY_DAY },
      { checkInDays: EVERY_DAY, checkOutDays: [] },
      { checkInDays: ['monday', 'monday'], checkOutDays: EVERY_DAY },
    ];
    for (const body of refused) {
      expect((await declare(app, id, body, owner.token)).status).toBe(422);
    }
    expect(await daysOf(app, id, owner.token)).toEqual(before);
  });

  it('is declared by the host of the listing only', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    const body = { checkInDays: ['saturday'], checkOutDays: ['monday'] };

    expect((await declare(app, id, body)).status).toBe(401);
    expect((await declare(app, id, body, traveller.token)).status).toBe(403);
    expect(await daysOf(app, id, owner.token)).toEqual({ checkInDays: EVERY_DAY, checkOutDays: EVERY_DAY });
  });
});

describe('quotes for the days a listing takes', () => {
  it('refuses a stay whose check-in falls on a day the listing does not take', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    await declare(app, id, { checkInDays: ['saturday'], checkOutDays: EVERY_DAY }, owner.token);

    const monday = nextOn(MONDAY);
    expect((await quote(app, id, traveller, monday, after(monday, 2))).status).toBe(422);
  });

  it('refuses a stay whose check-out falls on a day the listing does not take', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    await declare(app, id, { checkInDays: EVERY_DAY, checkOutDays: ['saturday'] }, owner.token);

    const saturday = nextOn(SATURDAY);
    expect((await quote(app, id, traveller, saturday, after(saturday, 2))).status).toBe(422);
  });

  it('makes a quote for a stay that starts and ends on days the listing takes', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    await declare(app, id, { checkInDays: ['saturday'], checkOutDays: ['monday'] }, owner.token);

    const saturday = nextOn(SATURDAY);
    expect((await quote(app, id, traveller, saturday, after(saturday, 2))).status).toBe(201);
  });
});

describe('search for the days a listing takes', () => {
  it('finds the listing for a stay that starts and ends on days it takes, and for no dates at all', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { checkInDays: ['saturday'], checkOutDays: ['monday'] }, owner.token);

    const saturday = nextOn(SATURDAY);
    expect(await foundFor(app, { checkIn: saturday, checkOut: after(saturday, 2) })).toEqual([id]);
    expect(await foundFor(app)).toEqual([id]);
  });

  it('does not find the listing for a stay that starts on a day it does not take', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { checkInDays: ['saturday'], checkOutDays: EVERY_DAY }, owner.token);

    const monday = nextOn(MONDAY);
    expect(await foundFor(app, { checkIn: monday, checkOut: after(monday, 2) })).toEqual([]);
  });

  it('does not find the listing for a stay that ends on a day it does not take', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { checkInDays: EVERY_DAY, checkOutDays: ['saturday'] }, owner.token);

    const monday = nextOn(MONDAY);
    expect(await foundFor(app, { checkIn: monday, checkOut: after(monday, 2) })).toEqual([]);
  });
});

describe('the day of a date', () => {
  it('is the day of the date in UTC, so a time late in one day is still that day', async () => {
    // 2026-11-06 is a Friday and 2026-11-07 a Saturday, in UTC.
    expect(dayNameOf(Date.UTC(2026, 10, 6, 23, 59))).toBe('friday');
    expect(dayNameOf(Date.UTC(2026, 10, 7))).toBe('saturday');
    expect(dayNameOf(Date.UTC(2026, 10, 8))).toBe('sunday');
    expect(dayNameOf(Date.UTC(2026, 10, 2))).toBe('monday');
  });

  it('checks a list of days into the order of the week', () => {
    expect(checkArrivalDays({ checkInDays: ['sunday', 'monday'], checkOutDays: ['friday'] })).toEqual({
      checkInDays: ['monday', 'sunday'],
      checkOutDays: ['friday'],
    });
  });
});
