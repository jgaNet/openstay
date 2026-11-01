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
const DEFAULT_RULES = {
  pets: false,
  smoking: false,
  events: false,
  checkInFrom: '15:00',
  checkOutBefore: '11:00',
};
const STRICT_RULES = {
  pets: true,
  smoking: false,
  events: true,
  checkInFrom: '14:30',
  checkOutBefore: '10:15',
};

interface Account {
  id: string;
  token: string;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-house-rules-'));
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
  return ((await response.json()) as { id: string }).id;
}

function declare(app: Application, id: string, body: unknown, token?: string) {
  return send(app, 'PUT', `/listings/${id}/house-rules`, body, token);
}

async function rulesOf(app: Application, id: string, token?: string) {
  const listing = (await (await send(app, 'GET', `/listings/${id}`, undefined, token)).json()) as {
    houseRules: unknown;
  };
  return listing.houseRules;
}

/** A quote for a stay two nights long, starting in ten days, and the answer it gave. */
async function quoteOf(app: Application, listingId: string, traveller: Account) {
  const response = await send(
    app,
    'POST',
    '/quotes',
    { listingId, checkIn: daysFromToday(10), checkOut: daysFromToday(12), guests: 1 },
    traveller.token,
  );
  expect(response.status).toBe(201);
  const { id } = (await response.json()) as { id: string };
  return (await (await send(app, 'GET', `/quotes/${id}`, undefined, traveller.token)).json()) as {
    id: string;
    houseRules: unknown;
  };
}

describe('the house rules of a listing', () => {
  it('allow nothing, and arrive from 15:00 and leave before 11:00, until the host declares them', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    expect(await rulesOf(app, id, owner.token)).toEqual(DEFAULT_RULES);
  });

  it('are declared by the host, all at once, and read on the listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);

    const response = await declare(app, id, STRICT_RULES, owner.token);
    expect(response.status).toBe(200);
    expect(await rulesOf(app, id, owner.token)).toEqual(STRICT_RULES);
  });

  it('replace the earlier declaration whole', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, STRICT_RULES, owner.token);

    expect((await declare(app, id, DEFAULT_RULES, owner.token)).status).toBe(200);
    expect(await rulesOf(app, id, owner.token)).toEqual(DEFAULT_RULES);
  });

  it('are visible to anyone who sees the listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token);
    await declare(app, id, STRICT_RULES, owner.token);

    expect(await rulesOf(app, id)).toEqual(STRICT_RULES);
  });

  it.each([
    ['00:00', '23:59'],
    ['09:05', '12:00'],
  ])('accept the times %s and %s, the first and last of the day', async (checkInFrom, checkOutBefore) => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    const rules = { ...DEFAULT_RULES, checkInFrom, checkOutBefore };
    expect((await declare(app, id, rules, owner.token)).status).toBe(200);
    expect(await rulesOf(app, id, owner.token)).toEqual(rules);
  });

  it.each(['25:00', 'noon', '9:00', '24:00', '12:60', '12:5', '1200', '', ' 12:00', '12:00 ', '12:00:00'])(
    'refuses the time %j, for arrival and for departure',
    async time => {
      const app = await start();
      const owner = await account(app, 'host@example.com', ['host']);
      const id = await listingOf(app, owner);
      await declare(app, id, STRICT_RULES, owner.token);

      expect((await declare(app, id, { ...STRICT_RULES, checkInFrom: time }, owner.token)).status).toBe(422);
      expect((await declare(app, id, { ...STRICT_RULES, checkOutBefore: time }, owner.token)).status).toBe(422);
      expect(await rulesOf(app, id, owner.token)).toEqual(STRICT_RULES);
    },
  );

  it('refuses a flag that is not a boolean, or a body with a field missing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    expect((await declare(app, id, { ...STRICT_RULES, pets: 'yes' }, owner.token)).status).toBe(400);
    expect((await declare(app, id, { ...STRICT_RULES, smoking: 1 }, owner.token)).status).toBe(400);
    expect((await declare(app, id, { ...STRICT_RULES, events: undefined }, owner.token)).status).toBe(400);
    expect((await declare(app, id, { ...STRICT_RULES, checkInFrom: 1500 }, owner.token)).status).toBe(400);
    const withoutDeparture: Partial<typeof STRICT_RULES> = { ...STRICT_RULES };
    delete withoutDeparture.checkOutBefore;
    expect((await declare(app, id, withoutDeparture, owner.token)).status).toBe(400);
    expect(await rulesOf(app, id, owner.token)).toEqual(DEFAULT_RULES);
  });

  it('is refused for a traveller, or for a host who does not own the listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    // Published, so that the others can see the listing and are refused for not being its host.
    expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);

    expect((await declare(app, id, STRICT_RULES, guest.token)).status).toBe(403);
    expect((await declare(app, id, STRICT_RULES, other.token)).status).toBe(403);
    expect((await declare(app, id, STRICT_RULES)).status).toBe(401);
    expect(await rulesOf(app, id)).toEqual(DEFAULT_RULES);
  });

  it('is refused for an archived listing, which stays as it was', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, STRICT_RULES, owner.token);
    await send(app, 'POST', `/listings/${id}/archive`, undefined, owner.token);

    expect((await declare(app, id, DEFAULT_RULES, owner.token)).status).toBe(409);
    expect(await rulesOf(app, id, owner.token)).toEqual(STRICT_RULES);
  });

  it('answers 404 for a listing that does not exist', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    expect((await declare(app, 'no-such-listing', STRICT_RULES, owner.token)).status).toBe(404);
  });
});

describe('the house rules a quote and a booking keep', () => {
  it('a quote shows the house rules and the times of the listing as they were when it was given', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token);
    await declare(app, id, STRICT_RULES, owner.token);

    const quote = await quoteOf(app, id, guest);
    expect(quote.houseRules).toEqual(STRICT_RULES);
  });

  it('a quote shows the defaults when the listing has declared no rules', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token);

    expect((await quoteOf(app, id, guest)).houseRules).toEqual(DEFAULT_RULES);
  });

  it('a quote keeps the rules it was given with when the host declares others afterwards', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token);
    await declare(app, id, STRICT_RULES, owner.token);
    const quote = await quoteOf(app, id, guest);

    await declare(app, id, DEFAULT_RULES, owner.token);
    const read = (await (await send(app, 'GET', `/quotes/${quote.id}`, undefined, guest.token)).json()) as {
      houseRules: unknown;
    };
    expect(read.houseRules).toEqual(STRICT_RULES);
    expect((await quoteOf(app, id, guest)).houseRules).toEqual(DEFAULT_RULES);
  });

  it('a booking keeps the house rules its quote showed, whatever the listing says afterwards', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token);
    await declare(app, id, STRICT_RULES, owner.token);
    const quote = await quoteOf(app, id, guest);

    const booked = await send(app, 'POST', '/bookings', { quoteId: quote.id }, guest.token);
    expect(booked.status).toBe(201);
    const { id: bookingId } = (await booked.json()) as { id: string };

    await declare(app, id, DEFAULT_RULES, owner.token);
    const read = (await (await send(app, 'GET', `/bookings/${bookingId}`, undefined, guest.token)).json()) as {
      houseRules: unknown;
    };
    expect(read.houseRules).toEqual(STRICT_RULES);
    const hostRead = (await (await send(app, 'GET', `/bookings/${bookingId}`, undefined, owner.token)).json()) as {
      houseRules: unknown;
    };
    expect(hostRead.houseRules).toEqual(STRICT_RULES);
  });

  it('a booking made after the host declares new rules keeps those, not the earlier ones', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token);
    await declare(app, id, STRICT_RULES, owner.token);
    const earlier = await quoteOf(app, id, guest);
    await declare(app, id, DEFAULT_RULES, owner.token);
    const later = await quoteOf(app, id, guest);

    const booked = await send(app, 'POST', '/bookings', { quoteId: later.id }, guest.token);
    const { id: bookingId } = (await booked.json()) as { id: string };
    const read = (await (await send(app, 'GET', `/bookings/${bookingId}`, undefined, guest.token)).json()) as {
      houseRules: unknown;
    };
    expect(read.houseRules).toEqual(DEFAULT_RULES);
    // The earlier quote is still the one it was: its rules were kept, and it is not what the later booking used.
    expect(earlier.houseRules).toEqual(STRICT_RULES);
  });

  it('a booking that is cancelled still shows the rules it was made with', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token);
    await declare(app, id, STRICT_RULES, owner.token);
    const quote = await quoteOf(app, id, guest);
    const { id: bookingId } = (await (
      await send(app, 'POST', '/bookings', { quoteId: quote.id }, guest.token)
    ).json()) as { id: string };

    await send(app, 'POST', `/bookings/${bookingId}/cancel`, undefined, guest.token);
    const read = (await (await send(app, 'GET', `/bookings/${bookingId}`, undefined, guest.token)).json()) as {
      status: string;
      houseRules: unknown;
    };
    expect(read.status).toBe('cancelled');
    expect(read.houseRules).toEqual(STRICT_RULES);
  });
});

describe('a database written before house rules and amenities existed', () => {
  it('answers no amenities and the default house rules for its listings', async () => {
    const databasePath = join(directory, 'openstay.db');
    const old = new DatabaseSync(databasePath);
    old.exec(`
      CREATE TABLE listings (
        id TEXT PRIMARY KEY, host_id TEXT NOT NULL, title TEXT NOT NULL, city TEXT NOT NULL,
        capacity INTEGER NOT NULL, nightly_price INTEGER NOT NULL, cleaning_fee INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL
      );
    `);
    old
      .prepare(
        `INSERT INTO listings VALUES ('11111111-1111-1111-1111-111111111111', 'host-id', 'Old loft', 'Lisbon', 2, 12000, 0, 'flexible', 'published', '2026-01-01T00:00:00.000Z')`,
      )
      .run();
    old.close();

    const app = await createApplication({ databasePath });
    await app.start(0);
    started.push(app);
    const response = await send(app, 'GET', '/listings/11111111-1111-1111-1111-111111111111');
    expect(await response.json()).toMatchObject({ amenities: [], houseRules: DEFAULT_RULES });
  });
});
