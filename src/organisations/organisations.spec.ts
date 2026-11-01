import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // The bodies are read loosely here: each test checks the shape it asserts on.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

const NOWHERE = '00000000-0000-4000-8000-000000000000';

describe('organisations', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-organisations-'));
    databasePath = join(folder, 'openstay.db');
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    rmSync(folder, { recursive: true, force: true });
  });

  async function start(): Promise<Application> {
    app = await createApplication({ databasePath });
    await app.start(0);
    return app;
  }

  async function request(
    method: string,
    path: string,
    { body, token }: { body?: unknown; token?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  // Each call signs up a new account, so a test may ask for as many as it needs.
  let accountCount = 0;
  async function accountWith(roles: string[]): Promise<string> {
    const email = `org${++accountCount}@example.com`;
    const signedUp = await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } });
    expect(signedUp.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  /** Creates a listing for `token`, leaves it a draft, and returns its id. */
  async function draftIn(token: string, overrides: Record<string, unknown> = {}): Promise<string> {
    const created = await request('POST', '/listings', { token, body: { ...DESCRIPTION, ...overrides } });
    expect(created.status).toBe(201);
    return created.body.id as string;
  }

  /** Creates a listing for `token`, publishes it, and returns its id. */
  async function listingIn(token: string, overrides: Record<string, unknown> = {}): Promise<string> {
    const id = await draftIn(token, overrides);
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  /** Creates an organisation for `token` and returns its id. */
  async function organisationOf(token: string, name = 'Harbour Stays Ltd'): Promise<string> {
    const created = await request('POST', '/organisations', { token, body: { name } });
    expect(created.status).toBe(201);
    return created.body.id as string;
  }

  const create = (body: unknown, token?: string) => request('POST', '/organisations', { body, token });
  const read = (id: string, token?: string) => request('GET', `/organisations/${id}`, { token });
  const mine = (token?: string) => request('GET', '/organisations/mine', { token });
  const move = (listingId: string, organisationId: unknown, token?: string) =>
    request('POST', `/listings/${listingId}/move-to-organisation`, { token, body: { organisationId } });
  const listingRead = (id: string, token?: string) => request('GET', `/listings/${id}`, { token });

  describe('creating an organisation', () => {
    it('creates one for a host, who is its owner, and answers its id', async () => {
      await start();
      const hostToken = await host();

      const created = await create({ name: 'Harbour Stays Ltd' }, hostToken);
      expect(created.status).toBe(201);
      expect(created.body.id).toEqual(expect.any(String));

      expect(await read(created.body.id, hostToken)).toEqual({
        status: 200,
        body: {
          id: created.body.id,
          name: 'Harbour Stays Ltd',
          ownerId: expect.any(String),
          listingIds: [],
          members: [],
        },
      });
    });

    it('keeps the name without its surrounding spaces', async () => {
      await start();
      const hostToken = await host();
      const id = (await create({ name: '  Harbour Stays  ' }, hostToken)).body.id;
      expect((await read(id, hostToken)).body.name).toBe('Harbour Stays');
    });

    it('accepts a name of exactly 1 and of exactly 100 characters', async () => {
      await start();
      const hostToken = await host();
      expect((await create({ name: 'A' }, hostToken)).status).toBe(201);
      expect((await create({ name: 'é'.repeat(100) }, hostToken)).status).toBe(201);
    });

    it('refuses a name of 101 characters, or one that is only spaces, with 422', async () => {
      await start();
      const hostToken = await host();
      const tooLong = await create({ name: 'a'.repeat(101) }, hostToken);
      expect(tooLong.status).toBe(422);
      expect(tooLong.body).toEqual({ error: 'name must have 1 to 100 characters, not only spaces' });

      const blank = await create({ name: '    ' }, hostToken);
      expect(blank.status).toBe(422);
      expect(blank.body).toEqual({ error: 'name must have 1 to 100 characters, not only spaces' });
      expect(await mine(hostToken)).toEqual({ status: 200, body: [] });
    });

    it('refuses a missing or mistyped name with 400', async () => {
      await start();
      const hostToken = await host();
      expect((await create({}, hostToken)).status).toBe(400);
      expect((await create({ name: 7 }, hostToken)).status).toBe(400);
    });

    it('refuses a traveller with 403, since only a host creates an organisation', async () => {
      await start();
      const travellerToken = await traveller();
      const reply = await create({ name: 'Nope' }, travellerToken);
      expect(reply.status).toBe(403);
      expect(reply.body).toEqual({ error: 'only a host can create an organisation' });
    });

    it('refuses a request with no token, or a token that proves nothing, with 401', async () => {
      await start();
      const noToken = await create({ name: 'Nope' });
      expect(noToken.status).toBe(401);
      expect(noToken.body).toEqual({ error: 'sign in to manage organisations' });
      expect((await create({ name: 'Nope' }, 'not-a-token')).status).toBe(401);
    });
  });

  describe('moving a listing into an organisation', () => {
    it('moves a listing the host holds, which then names its organisation', async () => {
      await start();
      const hostToken = await host();
      const organisation = await organisationOf(hostToken);
      const listing = await listingIn(hostToken);

      const moved = await move(listing, organisation, hostToken);
      expect(moved.status).toBe(200);
      expect(moved.body).toMatchObject({ id: listing, hostId: expect.any(String), organisationId: organisation });

      expect((await read(organisation, hostToken)).body.listingIds).toEqual([listing]);
    });

    it('shows the organisation to anyone who can see the listing, and null for one in none', async () => {
      await start();
      const hostToken = await host();
      const travellerToken = await traveller();
      const organisation = await organisationOf(hostToken);
      const inOne = await listingIn(hostToken);
      const inNone = await listingIn(hostToken);
      await move(inOne, organisation, hostToken);

      expect((await listingRead(inOne)).body.organisationId).toBe(organisation);
      expect((await listingRead(inOne, travellerToken)).body.organisationId).toBe(organisation);
      expect((await listingRead(inNone, travellerToken)).body.organisationId).toBeNull();
    });

    it('leaves the listing with its host, who still acts on it as before', async () => {
      await start();
      const hostToken = await host();
      const organisation = await organisationOf(hostToken);
      const listing = await listingIn(hostToken);
      await move(listing, organisation, hostToken);

      expect((await request('POST', `/listings/${listing}/suspend`, { token: hostToken })).status).toBe(200);
      expect((await request('POST', `/listings/${listing}/publish`, { token: hostToken })).status).toBe(200);
      expect(
        (await request('PUT', `/listings/${listing}`, { token: hostToken, body: { ...DESCRIPTION, title: 'Renamed' } }))
          .status,
      ).toBe(200);
    });

    it('lets nobody else act on a listing in an organisation', async () => {
      await start();
      const hostToken = await host();
      const otherHost = await host();
      const organisation = await organisationOf(hostToken);
      const listing = await listingIn(hostToken);
      await move(listing, organisation, hostToken);

      const suspended = await request('POST', `/listings/${listing}/suspend`, { token: otherHost });
      expect(suspended.status).toBe(403);
      expect((await listingRead(listing)).body.status).toBe('published');
    });

    it('refuses a listing already in an organisation with 409, even moved to the same one', async () => {
      await start();
      const hostToken = await host();
      const first = await organisationOf(hostToken, 'First');
      const second = await organisationOf(hostToken, 'Second');
      const listing = await listingIn(hostToken);
      await move(listing, first, hostToken);

      const again = await move(listing, second, hostToken);
      expect(again.status).toBe(409);
      expect(again.body).toEqual({ error: 'cannot move: the listing is already in an organisation' });
      expect((await move(listing, first, hostToken)).status).toBe(409);

      expect((await listingRead(listing)).body.organisationId).toBe(first);
      expect((await read(second, hostToken)).body.listingIds).toEqual([]);
    });

    it('refuses an archived listing with 409', async () => {
      await start();
      const hostToken = await host();
      const organisation = await organisationOf(hostToken);
      const listing = await listingIn(hostToken);
      await request('POST', `/listings/${listing}/archive`, { token: hostToken });

      const reply = await move(listing, organisation, hostToken);
      expect(reply.status).toBe(409);
      expect(reply.body).toEqual({ error: 'cannot move: the listing is archived' });
    });

    it('refuses a listing the caller is not the host of with 403, or 404 when they cannot see it', async () => {
      await start();
      const hostToken = await host();
      const otherHost = await host();
      const organisation = await organisationOf(otherHost);
      const published = await listingIn(hostToken);
      const draft = await draftIn(hostToken);

      const notHost = await move(published, organisation, otherHost);
      expect(notHost.status).toBe(403);
      expect(notHost.body).toEqual({ error: 'only its host can change a listing' });
      expect((await move(draft, organisation, otherHost)).status).toBe(404);
    });

    it('refuses an organisation the caller does not own with 404, as if it did not exist', async () => {
      await start();
      const hostToken = await host();
      const otherHost = await host();
      const theirs = await organisationOf(otherHost);
      const listing = await listingIn(hostToken);

      const reply = await move(listing, theirs, hostToken);
      expect(reply.status).toBe(404);
      expect(reply.body).toEqual({ error: 'no such organisation' });
      expect((await move(listing, NOWHERE, hostToken)).status).toBe(404);
      expect((await listingRead(listing)).body.organisationId).toBeNull();
    });

    it('refuses a listing that does not exist with 404', async () => {
      await start();
      const hostToken = await host();
      const organisation = await organisationOf(hostToken);
      const reply = await move(NOWHERE, organisation, hostToken);
      expect(reply.status).toBe(404);
      expect(reply.body).toEqual({ error: 'no such listing' });
    });

    it('refuses a missing organisation id with 400', async () => {
      await start();
      const hostToken = await host();
      const listing = await listingIn(hostToken);
      expect((await move(listing, undefined, hostToken)).status).toBe(400);
    });

    it('refuses a request with no token with 401', async () => {
      await start();
      const hostToken = await host();
      const organisation = await organisationOf(hostToken);
      const listing = await listingIn(hostToken);
      const reply = await move(listing, organisation);
      expect(reply.status).toBe(401);
      expect(reply.body).toEqual({ error: 'sign in to manage organisations' });
    });
  });

  describe('reading an organisation', () => {
    it('lists its listings, the most recently created first', async () => {
      await start();
      const hostToken = await host();
      const organisation = await organisationOf(hostToken);
      const a = await listingIn(hostToken);
      const b = await listingIn(hostToken);
      await move(a, organisation, hostToken);
      await move(b, organisation, hostToken);

      expect((await read(organisation, hostToken)).body.listingIds).toEqual([b, a]);
    });

    it('is refused to anyone but its owner with 404, as if it did not exist', async () => {
      await start();
      const hostToken = await host();
      const otherHost = await host();
      const organisation = await organisationOf(hostToken);

      expect(await read(organisation, otherHost)).toEqual({ status: 404, body: { error: 'no such organisation' } });
      expect((await read(organisation, await traveller())).status).toBe(404);
      expect((await read(NOWHERE, hostToken)).status).toBe(404);
    });

    it('refuses a request with no token with 401', async () => {
      await start();
      const hostToken = await host();
      const organisation = await organisationOf(hostToken);
      const reply = await read(organisation);
      expect(reply.status).toBe(401);
      expect(reply.body).toEqual({ error: 'sign in to manage organisations' });
    });
  });

  describe('the organisations a host owns', () => {
    it('lists them, the most recently created first, and only their own', async () => {
      await start();
      const hostToken = await host();
      const otherHost = await host();
      const first = await organisationOf(hostToken, 'First');
      const second = await organisationOf(hostToken, 'Second');
      await organisationOf(otherHost, 'Not mine');

      const list = await mine(hostToken);
      expect(list.status).toBe(200);
      expect(list.body.map((o: { id: string }) => o.id)).toEqual([second, first]);
      expect(list.body[0]).toEqual({
        id: second,
        name: 'Second',
        ownerId: expect.any(String),
        listingIds: [],
        members: [],
      });
    });

    it('is empty for a host who has created none', async () => {
      await start();
      expect(await mine(await host())).toEqual({ status: 200, body: [] });
    });

    it('is refused to a traveller with 403', async () => {
      await start();
      const reply = await mine(await traveller());
      expect(reply.status).toBe(403);
      expect(reply.body).toEqual({ error: 'only a host has organisations' });
    });

    it('refuses a request with no token with 401', async () => {
      await start();
      expect((await mine()).status).toBe(401);
    });
  });
});
