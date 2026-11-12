import { createApplication, Application } from '../app';
import { openFixture, testDatabase } from '../testing/database';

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

async function start(options: { clockOffsetDays?: number } = {}): Promise<Application> {
  const app = await createApplication({ databaseUrl, ...options });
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

const host = (app: Application, email = 'host@example.com') => account(app, email, ['host']);

async function createListing(app: Application, owner: Account): Promise<string> {
  const response = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** The host's calendar address of a listing, as the host reads it. */
async function linkOf(app: Application, listingId: string, reader: Account): Promise<string> {
  const response = await send(app, 'GET', `/listings/${listingId}/calendar-link`, undefined, reader.token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { url: string }).url;
}

/** The secret in a calendar address: the part between `/v1/calendars/` and `.ics`. */
function secretIn(url: string): string {
  const match = /^\/v1\/calendars\/([^/]+)\.ics$/.exec(url);
  expect(match).not.toBeNull();
  return match![1];
}

/** Reads a calendar address with no sign-in, as an outside site does, from the server's root. */
async function readCalendar(app: Application, url: string) {
  return fetch(`${app.address}${url}`);
}

describe('the secret calendar address', () => {
  it('is a path from the server root, with a secret of 32 or more letters and digits that is not the listing id', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await createListing(app, owner);

    const url = await linkOf(app, listingId, owner);

    expect(url.startsWith('/v1/calendars/')).toBe(true);
    expect(url.endsWith('.ics')).toBe(true);
    const secret = secretIn(url);
    expect(secret.length).toBeGreaterThanOrEqual(32);
    expect(secret).toMatch(/^[A-Za-z0-9]+$/);
    expect(secret.includes(listingId)).toBe(false);
  });

  it('is the same on every read, across a restart and on another server sharing the database', async () => {
    const first = await start();
    const owner = await host(first);
    const listingId = await createListing(first, owner);
    const url = await linkOf(first, listingId, owner);

    expect(await linkOf(first, listingId, owner)).toBe(url);
    const restarted = await start();
    expect(await linkOf(restarted, listingId, owner)).toBe(url);
  });

  it('is kept for listings made before it was, once the database is prepared again', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await createListing(app, owner);
    const before = secretIn(await linkOf(app, listingId, owner));

    // A listing from before the secret addresses: its row was never written.
    const database = await openFixture(databaseUrl);
    await database.prepare('DELETE FROM calendar_links WHERE listing_id = ?').run(listingId);

    const prepared = await start();
    const after = secretIn(await linkOf(prepared, listingId, owner));
    expect(after).toMatch(/^[0-9a-f]{64}$/);
    expect(after).not.toBe(before);
    expect(await linkOf(prepared, listingId, owner)).toBe(`/v1/calendars/${after}.ics`);
  });

  it('is read by the host, and by a manager of its organisation, and by no one else', async () => {
    const app = await start();
    const owner = await host(app);
    const manager = await account(app, 'manager@example.com', ['host']);
    const viewer = await account(app, 'viewer@example.com', ['host']);
    const stranger = await account(app, 'stranger@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const listingId = await createListing(app, owner);

    const created = await send(app, 'POST', '/organisations', { name: 'Lisbon stays' }, owner.token);
    const orgId = ((await created.json()) as { id: string }).id;
    const addManager = await send(
      app,
      'POST',
      `/organisations/${orgId}/members`,
      { email: 'manager@example.com', role: 'manager' },
      owner.token,
    );
    expect(addManager.status).toBe(201);
    const addViewer = await send(
      app,
      'POST',
      `/organisations/${orgId}/members`,
      { email: 'viewer@example.com', role: 'viewer' },
      owner.token,
    );
    expect(addViewer.status).toBe(201);
    const moved = await send(
      app,
      'POST',
      `/listings/${listingId}/move-to-organisation`,
      { organisationId: orgId },
      owner.token,
    );
    expect(moved.status).toBe(200);

    const url = await linkOf(app, listingId, owner);
    expect(await linkOf(app, listingId, manager)).toBe(url);

    for (const other of [viewer, stranger, traveller]) {
      expect((await send(app, 'GET', `/listings/${listingId}/calendar-link`, undefined, other.token)).status).toBe(404);
      expect(
        (await send(app, 'POST', `/listings/${listingId}/calendar-link/rotate`, undefined, other.token)).status,
      ).toBe(404);
    }
    expect((await send(app, 'GET', `/listings/${listingId}/calendar-link`)).status).toBe(401);
    expect((await send(app, 'POST', `/listings/${listingId}/calendar-link/rotate`)).status).toBe(401);
    expect((await send(app, 'GET', `/listings/not-a-listing/calendar-link`, undefined, owner.token)).status).toBe(404);
  });

  it('is replaced by the host: the new address works at once and the old one answers 404 at once', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await createListing(app, owner);
    const old = await linkOf(app, listingId, owner);

    const rotated = await send(app, 'POST', `/listings/${listingId}/calendar-link/rotate`, undefined, owner.token);
    expect(rotated.status).toBe(200);
    const { url } = (await rotated.json()) as { url: string };

    expect(secretIn(url)).not.toBe(secretIn(old));
    expect(secretIn(url).length).toBeGreaterThanOrEqual(32);
    expect(await linkOf(app, listingId, owner)).toBe(url);
    expect((await readCalendar(app, url)).status).toBe(200);
    expect((await readCalendar(app, old)).status).toBe(404);
  });

  it('answers 404 for the old address on every server, after a rotation', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await createListing(app, owner);
    const old = await linkOf(app, listingId, owner);
    await send(app, 'POST', `/listings/${listingId}/calendar-link/rotate`, undefined, owner.token);

    const other = await start();
    expect((await readCalendar(other, old)).status).toBe(404);
    expect((await readCalendar(app, old)).status).toBe(404);
    const stillNew = await linkOf(other, listingId, owner);
    expect((await readCalendar(other, stillNew)).status).toBe(200);
  });

  it('answers 404 for a calendar address that is not a listing and for one without the .ics ending', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await createListing(app, owner);
    const url = await linkOf(app, listingId, owner);
    const secret = secretIn(url);

    expect((await readCalendar(app, `/v1/calendars/${'a'.repeat(64)}.ics`)).status).toBe(404);
    expect((await readCalendar(app, `/v1/calendars/${secret}`)).status).toBe(404);
    expect((await readCalendar(app, `/v1/calendars/${secret}.ical`)).status).toBe(404);
    expect((await readCalendar(app, `/v1/calendars/${listingId}.ics`)).status).toBe(404);
  });

  it('is read without signing in, as a text/calendar file', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await createListing(app, owner);
    const url = await linkOf(app, listingId, owner);

    const response = await readCalendar(app, url);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/calendar');
    expect(await response.text()).toMatch(/^BEGIN:VCALENDAR\r\n/);
  });
});
