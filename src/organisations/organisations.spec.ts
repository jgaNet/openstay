import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
const HOUSE_RULES = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };

interface Account {
  id: string;
  token: string;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-organisations-'));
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

/** A listing as its host made it, left as a draft. Each step is checked, so a set-up that is refused fails here. */
async function draft(app: Application, owner: Account, title = DESCRIPTION.title): Promise<string> {
  const created = await send(app, 'POST', '/listings', { ...DESCRIPTION, title }, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'PUT', `/listings/${id}/house-rules`, HOUSE_RULES, owner.token)).status).toBe(200);
  return id;
}

/** A published listing. */
async function published(app: Application, owner: Account, title?: string): Promise<string> {
  const id = await draft(app, owner, title);
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** An organisation the host creates, checked to be created. */
async function organisation(app: Application, owner: Account, name = 'Harbour Co'): Promise<string> {
  const response = await send(app, 'POST', '/organisations', { name }, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function move(app: Application, listingId: string, organisationId: string, token: string): Promise<Response> {
  return send(app, 'POST', `/listings/${listingId}/move-to-organisation`, { organisationId }, token);
}

/** The listing as a viewer reads it. */
async function listingOf(
  app: Application,
  listingId: string,
  token?: string,
): Promise<{ organisationId: string | null }> {
  const response = await send(app, 'GET', `/listings/${listingId}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as { organisationId: string | null };
}

describe('creating an organisation', () => {
  it('creates it for a host, who is its owner', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);

    const response = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token);
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };

    const read = await send(app, 'GET', `/organisations/${id}`, undefined, owner.token);
    expect(await read.json()).toEqual({ id, name: 'Harbour Co', ownerId: owner.id, listingIds: [], members: [] });
  });

  it('trims the name', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await organisation(app, owner, '  Harbour Co  ');

    const read = await send(app, 'GET', `/organisations/${id}`, undefined, owner.token);
    expect(((await read.json()) as { name: string }).name).toBe('Harbour Co');
  });

  it('accepts a name of 1 to 100 characters', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);

    expect((await send(app, 'POST', '/organisations', { name: 'H' }, owner.token)).status).toBe(201);
    expect((await send(app, 'POST', '/organisations', { name: 'H'.repeat(100) }, owner.token)).status).toBe(201);
  });

  it('refuses a name that is empty, only spaces, or longer than 100 characters', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);

    for (const name of ['', '   ', 'H'.repeat(101)]) {
      const response = await send(app, 'POST', '/organisations', { name }, owner.token);
      expect(response.status).toBe(422);
    }
  });

  it('is refused to a traveller, and to someone not signed in', async () => {
    const app = await start();
    const traveller = await account(app, 'traveller@example.com', ['traveller']);

    expect((await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, traveller.token)).status).toBe(403);
    expect((await send(app, 'POST', '/organisations', { name: 'Harbour Co' })).status).toBe(401);
  });
});

describe('reading an organisation', () => {
  it('lets its owner read it, with its listings in the order they were created', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await organisation(app, owner);
    const first = await published(app, owner, 'First');
    const second = await draft(app, owner, 'Second');
    expect((await move(app, second, id, owner.token)).status).toBe(200);
    expect((await move(app, first, id, owner.token)).status).toBe(200);

    const response = await send(app, 'GET', `/organisations/${id}`, undefined, owner.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      id,
      name: 'Harbour Co',
      ownerId: owner.id,
      listingIds: [first, second],
      members: [],
    });
  });

  it('hides it from anyone else, as if it did not exist', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other-host@example.com', ['host']);
    const id = await organisation(app, owner);

    expect((await send(app, 'GET', `/organisations/${id}`, undefined, other.token)).status).toBe(404);
    expect((await send(app, 'GET', `/organisations/${id}`)).status).toBe(401);
    expect((await send(app, 'GET', `/organisations/${randomUUID()}`, undefined, owner.token)).status).toBe(404);
  });

  it('lists the organisations its owner has, the most recently created first', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other-host@example.com', ['host']);
    const older = await organisation(app, owner, 'Older');
    const newer = await organisation(app, owner, 'Newer');
    await organisation(app, other, 'Someone else');

    const response = await send(app, 'GET', '/organisations/mine', undefined, owner.token);
    expect(response.status).toBe(200);
    const listed = (await response.json()) as { id: string }[];
    expect(listed.map(row => row.id)).toEqual([newer, older]);
  });

  it('lists nothing for an account that owns no organisation', async () => {
    const app = await start();
    const traveller = await account(app, 'traveller@example.com', ['traveller']);

    const response = await send(app, 'GET', '/organisations/mine', undefined, traveller.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });
});

describe('moving a listing into an organisation', () => {
  it('moves a listing its host owns into an organisation its host owns', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await organisation(app, owner);
    const listing = await published(app, owner);

    const response = await move(app, listing, id, owner.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: listing, organisationId: id });

    const read = await send(app, 'GET', `/organisations/${id}`, undefined, owner.token);
    expect(((await read.json()) as { listingIds: string[] }).listingIds).toEqual([listing]);
  });

  it('keeps the listing with its host, who still acts on it as before', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await organisation(app, owner);
    const listing = await published(app, owner);
    expect((await move(app, listing, id, owner.token)).status).toBe(200);

    expect((await send(app, 'POST', `/listings/${listing}/suspend`, undefined, owner.token)).status).toBe(200);
    expect((await send(app, 'POST', `/listings/${listing}/publish`, undefined, owner.token)).status).toBe(200);
    const mine = await send(app, 'GET', '/listings/mine', undefined, owner.token);
    expect(((await mine.json()) as { id: string; hostId: string }[])[0]).toMatchObject({
      id: listing,
      hostId: owner.id,
    });
  });

  it('is refused for a listing already in an organisation, whichever it is', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const first = await organisation(app, owner, 'First');
    const second = await organisation(app, owner, 'Second');
    const listing = await published(app, owner);
    expect((await move(app, listing, first, owner.token)).status).toBe(200);

    expect((await move(app, listing, second, owner.token)).status).toBe(409);
    expect((await move(app, listing, first, owner.token)).status).toBe(409);
    expect(await listingOf(app, listing, owner.token)).toMatchObject({ organisationId: first });
    const read = await send(app, 'GET', `/organisations/${second}`, undefined, owner.token);
    expect(((await read.json()) as { listingIds: string[] }).listingIds).toEqual([]);
  });

  it('is refused for an archived listing, which changes no more', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await organisation(app, owner);
    const listing = await published(app, owner);
    expect((await send(app, 'POST', `/listings/${listing}/archive`, undefined, owner.token)).status).toBe(200);

    expect((await move(app, listing, id, owner.token)).status).toBe(409);
    expect(await listingOf(app, listing, owner.token)).toMatchObject({ organisationId: null });
  });

  it('is refused for a listing another host owns, even when the mover owns the organisation', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const mover = await account(app, 'other-host@example.com', ['host']);
    const id = await organisation(app, mover);
    const listing = await published(app, owner);

    expect((await move(app, listing, id, mover.token)).status).toBe(403);
    expect(await listingOf(app, listing)).toMatchObject({ organisationId: null });
  });

  it('is refused for an organisation another host owns, and leaves the listing where it was', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other-host@example.com', ['host']);
    const theirs = await organisation(app, other);
    const listing = await published(app, owner);

    expect((await move(app, listing, theirs, owner.token)).status).toBe(404);
    expect(await listingOf(app, listing, owner.token)).toMatchObject({ organisationId: null });
  });

  it('is refused for an organisation that does not exist', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const listing = await published(app, owner);

    expect((await move(app, listing, randomUUID(), owner.token)).status).toBe(404);
  });

  it('is refused for a listing that does not exist, or that another host cannot see', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other-host@example.com', ['host']);
    const id = await organisation(app, owner);
    const draftListing = await draft(app, owner);

    expect((await move(app, randomUUID(), id, owner.token)).status).toBe(404);
    expect((await move(app, draftListing, id, other.token)).status).toBe(404);
  });

  it('is refused to a traveller, and to someone not signed in', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const id = await organisation(app, owner);
    const listing = await published(app, owner);

    expect((await move(app, listing, id, traveller.token)).status).toBe(403);
    expect((await send(app, 'POST', `/listings/${listing}/move-to-organisation`, { organisationId: id })).status).toBe(
      401,
    );
  });

  it('gives nobody else access to the organisation or the listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const other = await account(app, 'other-host@example.com', ['host']);
    const id = await organisation(app, owner);
    const listing = await published(app, owner);
    expect((await move(app, listing, id, owner.token)).status).toBe(200);

    expect((await send(app, 'GET', `/organisations/${id}`, undefined, traveller.token)).status).toBe(404);
    expect((await send(app, 'GET', `/organisations/${id}`, undefined, other.token)).status).toBe(404);
    expect((await send(app, 'POST', `/listings/${listing}/suspend`, undefined, other.token)).status).toBe(403);
    expect((await send(app, 'POST', `/listings/${listing}/suspend`, undefined, traveller.token)).status).toBe(403);
  });
});

describe('the organisation of a listing', () => {
  it('is null for a listing in none, and the organisation for one in it', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await organisation(app, owner);
    const loose = await published(app, owner, 'Loose');
    const inside = await published(app, owner, 'Inside');
    expect((await move(app, inside, id, owner.token)).status).toBe(200);

    expect(await listingOf(app, loose)).toMatchObject({ organisationId: null });
    expect(await listingOf(app, inside)).toMatchObject({ organisationId: id });
  });

  it('shows the organisation to anyone who can see the listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const id = await organisation(app, owner);
    const listing = await published(app, owner);
    expect((await move(app, listing, id, owner.token)).status).toBe(200);

    expect(await listingOf(app, listing)).toMatchObject({ organisationId: id });
    expect(await listingOf(app, listing, traveller.token)).toMatchObject({ organisationId: id });
  });
});
