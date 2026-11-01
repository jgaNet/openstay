import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApplication, Application } from '../app';

const PASSWORD = 'correct horse';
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

interface Day {
  date: string;
  available: boolean;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-calendar-'));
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

async function createListing(app: Application, owner: Account, body: unknown = DESCRIPTION): Promise<string> {
  const response = await send(app, 'POST', '/listings', body, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** A published listing, made by the host with these fields. */
async function published(app: Application, owner: Account): Promise<string> {
  const id = await createListing(app, owner);
  const response = await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token);
  expect(response.status).toBe(200);
  return id;
}

/** A listing in the given status, made by the steps a host takes to reach it. */
async function listingIn(app: Application, owner: Account, status: string): Promise<string> {
  const id = await createListing(app, owner);
  const steps: Record<string, string[]> = {
    draft: [],
    published: ['publish'],
    suspended: ['publish', 'suspend'],
    archived: ['archive'],
  };
  for (const step of steps[status]) {
    const response = await send(app, 'POST', `/listings/${id}/${step}`, undefined, owner.token);
    expect(response.status).toBe(200);
  }
  return id;
}

/** The calendar of a listing for a range, read as `viewer` (or as no one when it is left out). */
function calendarOf(app: Application, id: string, query: Record<string, string>, viewer?: Account) {
  const text = new URLSearchParams(query).toString();
  return send(app, 'GET', `/listings/${id}/calendar?${text}`, undefined, viewer?.token);
}

/** The days of `from` up to `to`, all bookable, except the ones listed as blocked. */
function days(from: string, to: string, blocked: string[] = []): Day[] {
  const result: Day[] = [];
  for (let time = Date.parse(`${from}T00:00:00Z`); time < Date.parse(`${to}T00:00:00Z`); time += 86_400_000) {
    const date = new Date(time).toISOString().slice(0, 10);
    result.push({ date, available: !blocked.includes(date) });
  }
  return result;
}

describe('blocking and freeing nights', () => {
  it('blocks the nights from `from` up to the night before `to`, and answers the calendar of that range', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    const response = await send(
      app,
      'POST',
      `/listings/${id}/block`,
      { from: '2026-12-01', to: '2026-12-04' },
      owner.token,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(days('2026-12-01', '2026-12-04', ['2026-12-01', '2026-12-02', '2026-12-03']));
  });

  it('nobody can book a blocked night, and the night `to` names is still bookable', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await send(app, 'POST', `/listings/${id}/block`, { from: '2026-12-01', to: '2026-12-03' }, owner.token);

    const response = await calendarOf(app, id, { from: '2026-11-30', to: '2026-12-04' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      { date: '2026-11-30', available: true },
      { date: '2026-12-01', available: false },
      { date: '2026-12-02', available: false },
      { date: '2026-12-03', available: true },
    ]);
  });

  it('frees blocked nights the same way, and only those nights', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await send(app, 'POST', `/listings/${id}/block`, { from: '2026-12-01', to: '2026-12-06' }, owner.token);

    const response = await send(
      app,
      'POST',
      `/listings/${id}/unblock`,
      { from: '2026-12-02', to: '2026-12-04' },
      owner.token,
    );
    expect(response.status).toBe(200);
    // The answer is the calendar of the range freed: both of its nights are now bookable.
    expect(await response.json()).toEqual(days('2026-12-02', '2026-12-04'));

    const whole = await calendarOf(app, id, { from: '2026-12-01', to: '2026-12-06' });
    expect(await whole.json()).toEqual(days('2026-12-01', '2026-12-06', ['2026-12-01', '2026-12-04', '2026-12-05']));
  });

  it('frees a night that is not blocked without changing anything', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    const response = await send(
      app,
      'POST',
      `/listings/${id}/unblock`,
      { from: '2026-12-01', to: '2026-12-02' },
      owner.token,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(days('2026-12-01', '2026-12-02'));
  });

  it('blocks a night that is already blocked without changing anything', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await send(app, 'POST', `/listings/${id}/block`, { from: '2026-12-01', to: '2026-12-03' }, owner.token);

    const response = await send(
      app,
      'POST',
      `/listings/${id}/block`,
      { from: '2026-12-02', to: '2026-12-04' },
      owner.token,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(days('2026-12-02', '2026-12-04', ['2026-12-02', '2026-12-03']));
  });

  it('keeps the blocked nights of one listing apart from another listing', async () => {
    const app = await start();
    const owner = await host(app);
    const blocked = await published(app, owner);
    const other = await published(app, owner);
    await send(app, 'POST', `/listings/${blocked}/block`, { from: '2026-12-01', to: '2026-12-02' }, owner.token);

    const response = await calendarOf(app, other, { from: '2026-12-01', to: '2026-12-02' });
    expect(await response.json()).toEqual(days('2026-12-01', '2026-12-02'));
  });

  it('lets the host block a draft listing, which the host sets up before publishing it', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await listingIn(app, owner, 'draft');

    const response = await send(
      app,
      'POST',
      `/listings/${id}/block`,
      { from: '2026-12-01', to: '2026-12-02' },
      owner.token,
    );
    expect(response.status).toBe(200);
  });

  it.each(['block', 'unblock'])('accepts a range of one night and a range of 365 nights for %s', async change => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    const one = await send(
      app,
      'POST',
      `/listings/${id}/${change}`,
      { from: '2026-12-01', to: '2026-12-02' },
      owner.token,
    );
    expect(one.status).toBe(200);
    const year = await send(
      app,
      'POST',
      `/listings/${id}/${change}`,
      { from: '2026-01-01', to: '2027-01-01' },
      owner.token,
    );
    expect(year.status).toBe(200);
    expect(await year.json()).toHaveLength(365);
  });

  it.each(['block', 'unblock'])('refuses a range of no night, or one of 366 nights, for %s', async change => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    const empty = await send(
      app,
      'POST',
      `/listings/${id}/${change}`,
      { from: '2026-12-01', to: '2026-12-01' },
      owner.token,
    );
    expect(empty.status).toBe(422);
    const backwards = await send(
      app,
      'POST',
      `/listings/${id}/${change}`,
      { from: '2026-12-05', to: '2026-12-01' },
      owner.token,
    );
    expect(backwards.status).toBe(422);
    const tooLong = await send(
      app,
      'POST',
      `/listings/${id}/${change}`,
      { from: '2026-01-01', to: '2027-01-02' },
      owner.token,
    );
    expect(tooLong.status).toBe(422);
  });

  it.each(['2026-02-30', '2026/12/01', 'tomorrow', '2026-12-1', ''])(
    'refuses the date %j, which is not a real YYYY-MM-DD day',
    async date => {
      const app = await start();
      const owner = await host(app);
      const id = await published(app, owner);

      const response = await send(app, 'POST', `/listings/${id}/block`, { from: date, to: '2026-12-10' }, owner.token);
      expect(response.status).toBe(422);
    },
  );

  it.each([{ from: '2026-12-01' }, { to: '2026-12-02' }, { from: 20261201, to: '2026-12-02' }])(
    'refuses a body that is missing a date or has one that is not text: %j',
    async body => {
      const app = await start();
      const owner = await host(app);
      const id = await published(app, owner);

      const response = await send(app, 'POST', `/listings/${id}/block`, body, owner.token);
      expect(response.status).toBe(400);
    },
  );

  it('refuses a traveller, and a host who does not own the listing', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other-host@example.com');
    const guest = await traveller(app);
    const id = await published(app, owner);
    const range = { from: '2026-12-01', to: '2026-12-02' };

    expect((await send(app, 'POST', `/listings/${id}/block`, range, guest.token)).status).toBe(403);
    expect((await send(app, 'POST', `/listings/${id}/block`, range, other.token)).status).toBe(403);
    expect((await send(app, 'POST', `/listings/${id}/unblock`, range, other.token)).status).toBe(403);
  });

  it('answers 401 without a token, before looking at the body', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    const response = await send(app, 'POST', `/listings/${id}/block`, { from: 'nonsense' });
    expect(response.status).toBe(401);
  });

  it("answers 404 for a listing that does not exist, and for another host's draft", async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other-host@example.com');
    const draft = await listingIn(app, owner, 'draft');
    const range = { from: '2026-12-01', to: '2026-12-02' };

    expect((await send(app, 'POST', '/listings/no-such-listing/block', range, owner.token)).status).toBe(404);
    expect((await send(app, 'POST', `/listings/${draft}/block`, range, other.token)).status).toBe(404);
  });

  it.each(['block', 'unblock'])('refuses to %s the nights of an archived listing', async change => {
    const app = await start();
    const owner = await host(app);
    const id = await listingIn(app, owner, 'archived');

    const response = await send(
      app,
      'POST',
      `/listings/${id}/${change}`,
      { from: '2026-12-01', to: '2026-12-02' },
      owner.token,
    );
    expect(response.status).toBe(409);
  });
});

describe('the calendar', () => {
  it('lets anyone who can see a published listing read its calendar, signed in or not', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await published(app, owner);
    const range = { from: '2026-12-01', to: '2026-12-03' };

    for (const viewer of [undefined, guest, owner]) {
      const response = await calendarOf(app, id, range, viewer);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(days('2026-12-01', '2026-12-03'));
    }
  });

  it('answers one day per night, from `from` up to the night before `to`, in date order, across a month end', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    const response = await calendarOf(app, id, { from: '2026-12-30', to: '2027-01-02' });
    expect(await response.json()).toEqual([
      { date: '2026-12-30', available: true },
      { date: '2026-12-31', available: true },
      { date: '2027-01-01', available: true },
    ]);
  });

  it('shows a draft listing only to its host: anyone else gets a 404', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const id = await listingIn(app, owner, 'draft');
    const range = { from: '2026-12-01', to: '2026-12-02' };

    expect((await calendarOf(app, id, range, owner)).status).toBe(200);
    expect((await calendarOf(app, id, range, guest)).status).toBe(404);
    expect((await calendarOf(app, id, range)).status).toBe(404);
  });

  it.each([
    { from: '2026-12-01' },
    { to: '2026-12-02' },
    { from: '2026-12-02', to: '2026-12-02' },
    { from: '2026-12-03', to: '2026-12-01' },
    { from: '2026-02-30', to: '2026-03-02' },
    { from: '2026-01-01', to: '2027-01-02' },
  ])('refuses the range %j with a 400', async range => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect((await calendarOf(app, id, range as Record<string, string>)).status).toBe(400);
  });

  it('answers 404 for a listing that does not exist', async () => {
    const app = await start();
    const response = await calendarOf(app, 'no-such-listing', { from: '2026-12-01', to: '2026-12-02' });
    expect(response.status).toBe(404);
  });
});

describe('the stay limits', () => {
  it('are one night and 365 nights until the host sets them, and the listing answers them', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    const read = await send(app, 'GET', `/listings/${id}`, undefined, owner.token);
    expect(await read.json()).toMatchObject({ minNights: 1, maxNights: 365 });
  });

  it('are set by the host, and the listing answers the new limits', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    const response = await send(
      app,
      'PUT',
      `/listings/${id}/stay-limits`,
      { minNights: 2, maxNights: 14 },
      owner.token,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id, status: 'published', minNights: 2, maxNights: 14 });

    const read = await send(app, 'GET', `/listings/${id}`, undefined, owner.token);
    expect(await read.json()).toMatchObject({ minNights: 2, maxNights: 14 });
  });

  it('accept a shortest and a longest stay that are the same, and the widest limits', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    expect(
      (await send(app, 'PUT', `/listings/${id}/stay-limits`, { minNights: 7, maxNights: 7 }, owner.token)).status,
    ).toBe(200);
    expect(
      (await send(app, 'PUT', `/listings/${id}/stay-limits`, { minNights: 1, maxNights: 365 }, owner.token)).status,
    ).toBe(200);
  });

  it.each([
    { minNights: 0, maxNights: 365 },
    { minNights: 1, maxNights: 366 },
    { minNights: -3, maxNights: 10 },
    { minNights: 5, maxNights: 4 },
  ])('refuses the limits %j with a 422, and keeps the limits it had', async limits => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);
    await send(app, 'PUT', `/listings/${id}/stay-limits`, { minNights: 2, maxNights: 14 }, owner.token);

    const response = await send(app, 'PUT', `/listings/${id}/stay-limits`, limits, owner.token);
    expect(response.status).toBe(422);
    const read = await send(app, 'GET', `/listings/${id}`, undefined, owner.token);
    expect(await read.json()).toMatchObject({ minNights: 2, maxNights: 14 });
  });

  it.each([{ minNights: 1.5, maxNights: 3 }, { minNights: '2', maxNights: 3 }, { minNights: 2 }])(
    'refuses a body that is not two whole numbers: %j',
    async limits => {
      const app = await start();
      const owner = await host(app);
      const id = await published(app, owner);

      const response = await send(app, 'PUT', `/listings/${id}/stay-limits`, limits, owner.token);
      expect(response.status).toBe(400);
    },
  );

  it('refuses a traveller, and a host who does not own the listing', async () => {
    const app = await start();
    const owner = await host(app);
    const other = await host(app, 'other-host@example.com');
    const guest = await traveller(app);
    const id = await published(app, owner);
    const limits = { minNights: 2, maxNights: 14 };

    expect((await send(app, 'PUT', `/listings/${id}/stay-limits`, limits, guest.token)).status).toBe(403);
    expect((await send(app, 'PUT', `/listings/${id}/stay-limits`, limits, other.token)).status).toBe(403);
  });

  it('answers 401 without a token', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await published(app, owner);

    const response = await send(app, 'PUT', `/listings/${id}/stay-limits`, { minNights: 2, maxNights: 14 });
    expect(response.status).toBe(401);
  });

  it('cannot be set on an archived listing', async () => {
    const app = await start();
    const owner = await host(app);
    const id = await listingIn(app, owner, 'archived');

    const response = await send(
      app,
      'PUT',
      `/listings/${id}/stay-limits`,
      { minNights: 2, maxNights: 14 },
      owner.token,
    );
    expect(response.status).toBe(409);
  });
});

describe('a database written before the calendar existed', () => {
  it('answers the default stay limits for its listings', async () => {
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

    const app = await start(databasePath);
    const response = await send(app, 'GET', '/listings/11111111-1111-1111-1111-111111111111');
    expect(await response.json()).toMatchObject({ minNights: 1, maxNights: 365 });
    expect(
      (await calendarOf(app, '11111111-1111-1111-1111-111111111111', { from: '2026-12-01', to: '2026-12-02' })).status,
    ).toBe(200);
  });
});
