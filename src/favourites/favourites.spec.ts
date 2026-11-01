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
  directory = mkdtempSync(join(tmpdir(), 'openstay-favourites-'));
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

async function favourite(app: Application, listingId: string, token: string): Promise<Response> {
  return send(app, 'POST', `/listings/${listingId}/favourite`, undefined, token);
}

async function unfavourite(app: Application, listingId: string, token: string): Promise<Response> {
  return send(app, 'POST', `/listings/${listingId}/unfavourite`, undefined, token);
}

/** The ids of the favourites, in the order they are listed. */
async function favouriteIds(app: Application, token: string): Promise<string[]> {
  const response = await send(app, 'GET', '/favourites', undefined, token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { id: string }[]).map(listing => listing.id);
}

describe('saving a published listing', () => {
  it('saves it, and the favourites list it with its title, city, nightly price and status', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const listing = await published(app, owner, 'Harbour loft');

    expect((await favourite(app, listing, traveller.token)).status).toBe(200);

    const response = await send(app, 'GET', '/favourites', undefined, traveller.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      { id: listing, title: 'Harbour loft', city: 'Lisbon', nightlyPrice: 12000, status: 'published' },
    ]);
  });

  it('saves a listing for a host as well as for a traveller', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other-host@example.com', ['host']);
    const listing = await published(app, owner);

    expect((await favourite(app, listing, other.token)).status).toBe(200);
    expect(await favouriteIds(app, other.token)).toEqual([listing]);
  });

  it('saving one already saved changes nothing: it is listed once, and keeps its place', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const first = await published(app, owner, 'First');
    const second = await published(app, owner, 'Second');
    await favourite(app, first, traveller.token);
    await favourite(app, second, traveller.token);

    expect((await favourite(app, first, traveller.token)).status).toBe(200);

    expect(await favouriteIds(app, traveller.token)).toEqual([second, first]);
  });

  it('refuses a listing that does not exist with 404', async () => {
    const app = await start();
    const traveller = await account(app, 'traveller@example.com', ['traveller']);

    const response = await favourite(app, '00000000-0000-0000-0000-000000000000', traveller.token);
    expect(response.status).toBe(404);
    expect(await favouriteIds(app, traveller.token)).toEqual([]);
  });

  it('refuses a draft with 404, to a traveller and to its own host alike', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const listing = await draft(app, owner);

    expect((await favourite(app, listing, traveller.token)).status).toBe(404);
    expect((await favourite(app, listing, owner.token)).status).toBe(404);
    expect(await favouriteIds(app, owner.token)).toEqual([]);
  });

  it('refuses a suspended listing with 404', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const listing = await published(app, owner);
    expect((await send(app, 'POST', `/listings/${listing}/suspend`, undefined, owner.token)).status).toBe(200);

    expect((await favourite(app, listing, traveller.token)).status).toBe(404);
    expect(await favouriteIds(app, traveller.token)).toEqual([]);
  });

  it('refuses an archived listing with 404', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const listing = await published(app, owner);
    expect((await send(app, 'POST', `/listings/${listing}/archive`, undefined, owner.token)).status).toBe(200);

    expect((await favourite(app, listing, traveller.token)).status).toBe(404);
    expect(await favouriteIds(app, traveller.token)).toEqual([]);
  });
});

describe('removing a favourite', () => {
  it('removes the listing from the favourites', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const listing = await published(app, owner);
    await favourite(app, listing, traveller.token);

    expect((await unfavourite(app, listing, traveller.token)).status).toBe(200);
    expect(await favouriteIds(app, traveller.token)).toEqual([]);
  });

  it('removing one not saved changes nothing, and can be repeated', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const saved = await published(app, owner, 'Saved');
    const notSaved = await published(app, owner, 'Not saved');
    await favourite(app, saved, traveller.token);

    expect((await unfavourite(app, notSaved, traveller.token)).status).toBe(200);
    expect((await unfavourite(app, notSaved, traveller.token)).status).toBe(200);
    expect((await unfavourite(app, saved, traveller.token)).status).toBe(200);
    expect((await unfavourite(app, saved, traveller.token)).status).toBe(200);
    expect(await favouriteIds(app, traveller.token)).toEqual([]);
  });

  it('removes a listing that was suspended since it was saved, so it is no longer listed', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const listing = await published(app, owner);
    await favourite(app, listing, traveller.token);
    await send(app, 'POST', `/listings/${listing}/suspend`, undefined, owner.token);

    expect((await unfavourite(app, listing, traveller.token)).status).toBe(200);
    expect(await favouriteIds(app, traveller.token)).toEqual([]);
  });

  it('saving again after removing puts the listing first', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const first = await published(app, owner, 'First');
    const second = await published(app, owner, 'Second');
    await favourite(app, first, traveller.token);
    await favourite(app, second, traveller.token);
    await unfavourite(app, first, traveller.token);

    await favourite(app, first, traveller.token);

    expect(await favouriteIds(app, traveller.token)).toEqual([first, second]);
  });
});

describe('the favourites list', () => {
  it('lists the most recently saved first', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const first = await published(app, owner, 'First');
    const second = await published(app, owner, 'Second');
    const third = await published(app, owner, 'Third');

    await favourite(app, first, traveller.token);
    await favourite(app, third, traveller.token);
    await favourite(app, second, traveller.token);

    expect(await favouriteIds(app, traveller.token)).toEqual([second, third, first]);
  });

  it('keeps a listing suspended or archived since it was saved, with its status', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const traveller = await account(app, 'traveller@example.com', ['traveller']);
    const suspended = await published(app, owner, 'Suspended');
    const archived = await published(app, owner, 'Archived');
    const kept = await published(app, owner, 'Kept');
    await favourite(app, suspended, traveller.token);
    await favourite(app, archived, traveller.token);
    await favourite(app, kept, traveller.token);
    await send(app, 'POST', `/listings/${suspended}/suspend`, undefined, owner.token);
    await send(app, 'POST', `/listings/${archived}/archive`, undefined, owner.token);

    const response = await send(app, 'GET', '/favourites', undefined, traveller.token);
    expect(response.status).toBe(200);
    const listed = (await response.json()) as { id: string; status: string }[];
    expect(listed.map(({ id, status }) => ({ id, status }))).toEqual([
      { id: kept, status: 'published' },
      { id: archived, status: 'archived' },
      { id: suspended, status: 'suspended' },
    ]);
  });

  it('is empty for an account that saved nothing', async () => {
    const app = await start();
    const traveller = await account(app, 'traveller@example.com', ['traveller']);

    expect(await favouriteIds(app, traveller.token)).toEqual([]);
  });

  it('shows each account its own favourites only', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const ann = await account(app, 'ann@example.com', ['traveller']);
    const ben = await account(app, 'ben@example.com', ['traveller']);
    const forAnn = await published(app, owner, 'For Ann');
    const forBen = await published(app, owner, 'For Ben');
    await favourite(app, forAnn, ann.token);
    await favourite(app, forBen, ben.token);

    expect(await favouriteIds(app, ann.token)).toEqual([forAnn]);
    expect(await favouriteIds(app, ben.token)).toEqual([forBen]);

    await unfavourite(app, forAnn, ben.token);
    expect(await favouriteIds(app, ann.token)).toEqual([forAnn]);
  });
});

describe('signing in', () => {
  it.each(['favourite', 'unfavourite'])('answers %s without a token with 401', async action => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const listing = await published(app, owner);

    expect((await send(app, 'POST', `/listings/${listing}/${action}`)).status).toBe(401);
  });

  it('answers the favourites without a token with 401', async () => {
    const app = await start();
    expect((await send(app, 'GET', '/favourites')).status).toBe(401);
  });

  it('answers with 401 for a token that proves no account', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const listing = await published(app, owner);

    expect((await favourite(app, listing, 'not-a-real-token')).status).toBe(401);
    expect((await send(app, 'GET', '/favourites', undefined, 'not-a-real-token')).status).toBe(401);
  });
});
