import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';
import { openDatabase } from '../database';

interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
  body: any;
}

interface Signed {
  id: string;
  token: string;
}

const PASSWORD = 'correct horse';
const description = {
  title: 'Sunny loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

describe('organisations', () => {
  let app: Application;
  let host: Signed;
  let otherHost: Signed;
  let traveller: Signed;

  async function start(): Promise<Application> {
    const started = await createApplication({ databasePath: ':memory:' });
    await started.start(0);
    return started;
  }

  async function send(method: string, path: string, body?: unknown, token?: string): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app.address}/${app.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }

  async function signIn(email: string, roles: string[]): Promise<Signed> {
    await send('POST', '/accounts', { email, password: PASSWORD, roles });
    const login = await send('POST', '/accounts/login', { email, password: PASSWORD });
    const me = await send('GET', '/accounts/me', undefined, login.body.token);
    return { id: me.body.id, token: login.body.token };
  }

  async function draftListing(token = host.token, title = description.title): Promise<string> {
    return (await send('POST', '/listings', { ...description, title }, token)).body.id;
  }

  async function publishedListing(token = host.token, title = description.title): Promise<string> {
    const id = await draftListing(token, title);
    await send('POST', `/listings/${id}/publish`, undefined, token);
    return id;
  }

  const create = (name: unknown, token: string | undefined = host.token) =>
    send('POST', '/organisations', { name }, token);
  const organisationOf = async (name = 'Coastal Stays', token = host.token): Promise<string> =>
    (await create(name, token)).body.id;
  const readOrganisation = (id: string, token: string | undefined = host.token) =>
    send('GET', `/organisations/${id}`, undefined, token);
  const move = (listingId: string, body: unknown, token: string | undefined = host.token) =>
    send('POST', `/listings/${listingId}/move-to-organisation`, body, token);
  const readListing = (id: string, token: string | undefined = host.token) =>
    send('GET', `/listings/${id}`, undefined, token);

  beforeEach(async () => {
    app = await start();
    host = await signIn('host@example.com', ['host']);
    otherHost = await signIn('other-host@example.com', ['host']);
    traveller = await signIn('traveller@example.com', ['traveller']);
  });

  afterEach(async () => {
    await app.stop();
  });

  it('needs a signed-in account for every organisation request, and a host for creating and listing organisations', async () => {
    const organisation = await organisationOf();
    const listing = await publishedListing();
    // Sent with no token at all, and with a token that belongs to no account.
    // Sent with `send` and the token as given: the helpers would fall back to the host for an absent token.
    for (const token of [undefined, 'not-a-real-token']) {
      expect((await send('POST', '/organisations', { name: 'Coastal Stays' }, token)).status).toBe(401);
      expect((await send('GET', '/organisations/mine', undefined, token)).status).toBe(401);
      expect((await send('GET', `/organisations/${organisation}`, undefined, token)).status).toBe(401);
      expect(
        (await send('POST', `/listings/${listing}/move-to-organisation`, { organisationId: organisation }, token))
          .status,
      ).toBe(401);
    }
    // A traveller is not a host, so creates no organisation and lists none.
    expect((await create('Coastal Stays', traveller.token)).status).toBe(403);
    expect((await send('GET', '/organisations/mine', undefined, traveller.token)).status).toBe(403);
  });

  it('creates an organisation its host owns, which has no listings until some are moved into it', async () => {
    const created = await create('Coastal Stays');
    expect(created.status).toBe(201);
    expect(created.body).toEqual({ id: expect.any(String) });

    const read = await readOrganisation(created.body.id);
    expect(read.status).toBe(200);
    expect(read.body).toEqual({
      id: created.body.id,
      name: 'Coastal Stays',
      ownerId: host.id,
      listingIds: [],
      members: [],
    });
  });

  it('stores the name without the spaces around it', async () => {
    const id = await organisationOf('   Coastal Stays  ');
    expect((await readOrganisation(id)).body.name).toBe('Coastal Stays');
  });

  it('accepts a name of 1 to 100 characters, and refuses a blank one or a longer one', async () => {
    expect((await create('x')).status).toBe(201);
    expect((await create('x'.repeat(100))).status).toBe(201);
    // Characters, not UTF-16 units: an emoji is one character.
    expect((await create('😀'.repeat(100))).status).toBe(201);

    expect((await create('x'.repeat(101))).status).toBe(422);
    expect((await create('😀'.repeat(101))).status).toBe(422);
    expect((await create('')).status).toBe(422);
    expect((await create('   ')).status).toBe(422);
  });

  it('refuses a name that is not a string, and a body that is not an object', async () => {
    expect((await create(5)).status).toBe(400);
    expect((await create(undefined)).status).toBe(400);
    expect((await send('POST', '/organisations', ['Coastal Stays'], host.token)).status).toBe(400);
    expect((await send('POST', '/organisations', undefined, host.token)).status).toBe(400);
  });

  it('shows an organisation only to its owner: another account, or no such id, is a 404', async () => {
    const id = await organisationOf();
    expect((await readOrganisation(id, otherHost.token)).status).toBe(404);
    expect((await readOrganisation(id, traveller.token)).status).toBe(404);
    expect((await readOrganisation('no-such-organisation')).status).toBe(404);
  });

  it("lists the owner's organisations, the most recently created first, and no one else's", async () => {
    const first = await organisationOf('First');
    const second = await organisationOf('Second');
    await organisationOf('Someone else', otherHost.token);

    const mine = await send('GET', '/organisations/mine', undefined, host.token);
    expect(mine.status).toBe(200);
    expect(mine.body.map((organisation: { id: string }) => organisation.id)).toEqual([second, first]);
    expect(mine.body[0]).toEqual({ id: second, name: 'Second', ownerId: host.id, listingIds: [], members: [] });

    const others = await send('GET', '/organisations/mine', undefined, otherHost.token);
    expect(others.body.map((organisation: { name: string }) => organisation.name)).toEqual(['Someone else']);
  });

  it('moves a listing its host owns into an organisation of the host, and the listing shows it', async () => {
    const organisation = await organisationOf();
    const listing = await publishedListing();

    const moved = await move(listing, { organisationId: organisation });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ id: listing, hostId: host.id, organisationId: organisation });

    expect((await readListing(listing, traveller.token)).body.organisationId).toBe(organisation);
    expect((await readOrganisation(organisation)).body.listingIds).toEqual([listing]);
  });

  it('leaves the listing its host keeps after the move: the host still changes it, and nobody else gains anything', async () => {
    const organisation = await organisationOf();
    const listing = await publishedListing();
    await move(listing, { organisationId: organisation });

    const changed = await send('PUT', `/listings/${listing}`, { ...description, title: 'Renamed' }, host.token);
    expect(changed.status).toBe(200);
    expect(changed.body.title).toBe('Renamed');
    expect((await send('PUT', `/listings/${listing}`, description, otherHost.token)).status).toBe(403);
    expect((await send('POST', `/listings/${listing}/suspend`, undefined, host.token)).status).toBe(200);
  });

  it('moves a draft, which stays unseen by anyone but its host', async () => {
    const organisation = await organisationOf();
    const draft = await draftListing();
    expect((await move(draft, { organisationId: organisation })).body.organisationId).toBe(organisation);

    expect((await readListing(draft, traveller.token)).status).toBe(404);
    expect((await readListing(draft)).body.organisationId).toBe(organisation);
  });

  it('answers null as the organisation of a listing never moved, for its host and for anyone who sees it', async () => {
    const listing = await publishedListing();
    expect((await readListing(listing)).body.organisationId).toBeNull();
    expect((await readListing(listing, traveller.token)).body.organisationId).toBeNull();
  });

  it('shows the organisation of a listing in the search results too', async () => {
    const organisation = await organisationOf();
    const listing = await publishedListing();
    await move(listing, { organisationId: organisation });

    const found = await send('GET', '/listings?city=Lisbon');
    expect(found.body).toEqual([expect.objectContaining({ id: listing, organisationId: organisation })]);
  });

  it('lists the listings moved into an organisation, the most recently created first', async () => {
    const organisation = await organisationOf();
    const first = await publishedListing(host.token, 'First');
    const second = await publishedListing(host.token, 'Second');
    await move(first, { organisationId: organisation });
    await move(second, { organisationId: organisation });

    expect((await readOrganisation(organisation)).body.listingIds).toEqual([second, first]);
  });

  it('refuses to move a listing already in an organisation, even into the one it is in, and changes nothing', async () => {
    const coastal = await organisationOf('Coastal');
    const city = await organisationOf('City');
    const listing = await publishedListing();
    expect((await move(listing, { organisationId: coastal })).status).toBe(200);

    expect((await move(listing, { organisationId: city })).status).toBe(409);
    expect((await move(listing, { organisationId: coastal })).status).toBe(409);

    expect((await readListing(listing)).body.organisationId).toBe(coastal);
    expect((await readOrganisation(city)).body.listingIds).toEqual([]);
    expect((await readOrganisation(coastal)).body.listingIds).toEqual([listing]);
  });

  it('refuses to move a listing into an organisation of someone else, and to move a listing of someone else', async () => {
    const mine = await organisationOf();
    const theirs = await organisationOf('Theirs', otherHost.token);
    const myListing = await publishedListing();
    const theirListing = await publishedListing(otherHost.token, 'Theirs');
    const theirDraft = await draftListing(otherHost.token, 'Their draft');

    // An organisation of someone else does not exist for the host: 404.
    expect((await move(myListing, { organisationId: theirs })).status).toBe(404);
    // A published listing of someone else is theirs (403); a draft of theirs does not exist for the host (404).
    expect((await move(theirListing, { organisationId: mine })).status).toBe(403);
    expect((await move(theirDraft, { organisationId: mine })).status).toBe(404);
    // A traveller may move nothing.
    expect((await move(myListing, { organisationId: mine }, traveller.token)).status).toBe(403);

    expect((await readListing(myListing)).body.organisationId).toBeNull();
    expect((await readListing(theirListing)).body.organisationId).toBeNull();
    expect((await readOrganisation(mine)).body.listingIds).toEqual([]);
  });

  it('refuses to move an archived listing, which changes no more', async () => {
    const organisation = await organisationOf();
    const listing = await publishedListing();
    await send('POST', `/listings/${listing}/archive`, undefined, host.token);

    expect((await move(listing, { organisationId: organisation })).status).toBe(409);
    expect((await readListing(listing)).body.organisationId).toBeNull();
  });

  it('refuses a move without an organisation id that is a string, or to an organisation that does not exist', async () => {
    const organisation = await organisationOf();
    const listing = await publishedListing();

    expect((await move(listing, {})).status).toBe(400);
    expect((await move(listing, { organisationId: 5 })).status).toBe(400);
    expect((await move(listing, ['x'])).status).toBe(400);
    expect((await move(listing, undefined)).status).toBe(400);
    expect((await move(listing, { organisationId: 'no-such-organisation' })).status).toBe(404);

    expect((await readListing(listing)).body.organisationId).toBeNull();
    expect((await move(listing, { organisationId: organisation })).status).toBe(200);
  });
});

describe('the organisation of a listing made before organisations', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'openstay-organisations-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('is none: the column is added and keeps the listing, and the organisations table is created', () => {
    const path = join(directory, 'openstay.db');
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE listings (
        id TEXT PRIMARY KEY, host_id TEXT NOT NULL, title TEXT NOT NULL, city TEXT NOT NULL,
        capacity INTEGER NOT NULL, nightly_price INTEGER NOT NULL, cleaning_fee INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, published_at TEXT
      );
      INSERT INTO listings VALUES ('old', 'host', 'Old place', 'Lisbon', 2, 12000, 0, 'flexible', 'published', '2026-01-01T00:00:00.000Z', NULL);
    `);
    old.close();

    const db = openDatabase(path);
    expect(db.prepare("SELECT title, organisation_id FROM listings WHERE id = 'old'").get()).toEqual({
      title: 'Old place',
      organisation_id: null,
    });
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'organisations'").get()).toEqual({
      name: 'organisations',
    });
    db.close();
  });
});
