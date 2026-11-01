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

describe('favourites', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-favourites-'));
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
    const email = `fav${++accountCount}@example.com`;
    const signedUp = await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } });
    expect(signedUp.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }
  const host = () => accountWith(['host']);
  const traveller = () => accountWith(['traveller']);

  /** Creates a draft listing for `token` and returns its id. */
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

  const save = (id: string, token?: string) => request('POST', `/listings/${id}/favourite`, { token });
  const unsave = (id: string, token?: string) => request('POST', `/listings/${id}/unfavourite`, { token });
  const favourites = (token?: string) => request('GET', '/favourites', { token });
  const idsOf = async (token: string) => (await favourites(token)).body.map((f: { id: string }) => f.id);

  describe('saving a listing', () => {
    it('saves a published listing, which the favourites list shows with its details', async () => {
      await start();
      const hostToken = await host();
      const travellerToken = await traveller();
      const id = await listingIn(hostToken);

      const saved = await save(id, travellerToken);
      expect(saved.status).toBe(200);

      const list = await favourites(travellerToken);
      expect(list).toEqual({
        status: 200,
        body: [{ id, title: 'Harbour loft', city: 'Lisbon', nightlyPrice: 12000, status: 'published' }],
      });
    });

    it('changes nothing when the listing is already saved', async () => {
      await start();
      const hostToken = await host();
      const travellerToken = await traveller();
      const first = await listingIn(hostToken, { title: 'First' });
      const second = await listingIn(hostToken, { title: 'Second' });
      await save(first, travellerToken);
      await save(second, travellerToken);

      // Saving `first` again is not a new save: it stays where it was, below `second`.
      expect((await save(first, travellerToken)).status).toBe(200);
      expect(await idsOf(travellerToken)).toEqual([second, first]);
    });

    it('lists the most recently saved first', async () => {
      await start();
      const hostToken = await host();
      const travellerToken = await traveller();
      const a = await listingIn(hostToken);
      const b = await listingIn(hostToken);
      const c = await listingIn(hostToken);
      await save(a, travellerToken);
      await save(b, travellerToken);
      await save(c, travellerToken);
      expect(await idsOf(travellerToken)).toEqual([c, b, a]);
    });

    it('moves a listing to the top when it is saved again after being removed', async () => {
      await start();
      const hostToken = await host();
      const travellerToken = await traveller();
      const a = await listingIn(hostToken);
      const b = await listingIn(hostToken);
      await save(a, travellerToken);
      await save(b, travellerToken);
      await unsave(a, travellerToken);
      await save(a, travellerToken);
      expect(await idsOf(travellerToken)).toEqual([a, b]);
    });

    it('refuses a draft with 409 to its host, saying it is a draft', async () => {
      await start();
      const hostToken = await host();
      const id = await draftIn(hostToken);
      const reply = await save(id, hostToken);
      expect(reply.status).toBe(409);
      expect(reply.body).toEqual({ error: 'cannot save: the listing is draft' });
      expect(await idsOf(hostToken)).toEqual([]);
    });

    it('refuses a draft with 404 to anyone else, as if it did not exist', async () => {
      await start();
      const hostToken = await host();
      const travellerToken = await traveller();
      const id = await draftIn(hostToken);
      const reply = await save(id, travellerToken);
      expect(reply.status).toBe(404);
      expect(reply.body).toEqual({ error: 'no such listing' });
    });

    it('refuses a suspended listing with 409 to its host, and with 404 to a traveller', async () => {
      await start();
      const hostToken = await host();
      const travellerToken = await traveller();
      const id = await listingIn(hostToken);
      expect((await request('POST', `/listings/${id}/suspend`, { token: hostToken })).status).toBe(200);

      const byHost = await save(id, hostToken);
      expect(byHost.status).toBe(409);
      expect(byHost.body).toEqual({ error: 'cannot save: the listing is suspended' });
      expect((await save(id, travellerToken)).status).toBe(404);
    });

    it('refuses an archived listing with 409 to its host', async () => {
      await start();
      const hostToken = await host();
      const travellerToken = await traveller();
      const id = await listingIn(hostToken);
      expect((await request('POST', `/listings/${id}/archive`, { token: hostToken })).status).toBe(200);

      const byHost = await save(id, hostToken);
      expect(byHost.status).toBe(409);
      expect(byHost.body).toEqual({ error: 'cannot save: the listing is archived' });
      expect((await save(id, travellerToken)).status).toBe(404);
    });

    it('refuses a listing that does not exist with 404', async () => {
      await start();
      const travellerToken = await traveller();
      const reply = await save('00000000-0000-4000-8000-000000000000', travellerToken);
      expect(reply.status).toBe(404);
      expect(reply.body).toEqual({ error: 'no such listing' });
    });

    it('refuses a request with no token, or a token that proves nothing, with 401', async () => {
      await start();
      const hostToken = await host();
      const id = await listingIn(hostToken);
      const noToken = await save(id);
      expect(noToken.status).toBe(401);
      expect(noToken.body).toEqual({ error: 'sign in to save favourites' });
      expect((await save(id, 'not-a-token')).status).toBe(401);
    });
  });

  describe('removing a listing', () => {
    it('removes a saved listing from the list', async () => {
      await start();
      const hostToken = await host();
      const travellerToken = await traveller();
      const id = await listingIn(hostToken);
      await save(id, travellerToken);

      expect((await unsave(id, travellerToken)).status).toBe(200);
      expect(await idsOf(travellerToken)).toEqual([]);
    });

    it('changes nothing when the listing is not saved', async () => {
      await start();
      const hostToken = await host();
      const travellerToken = await traveller();
      const kept = await listingIn(hostToken);
      const notSaved = await listingIn(hostToken);
      await save(kept, travellerToken);

      expect((await unsave(notSaved, travellerToken)).status).toBe(200);
      expect(await idsOf(travellerToken)).toEqual([kept]);
    });

    it('changes nothing for a listing that does not exist', async () => {
      await start();
      const travellerToken = await traveller();
      const reply = await unsave('00000000-0000-4000-8000-000000000000', travellerToken);
      expect(reply.status).toBe(200);
      expect(await idsOf(travellerToken)).toEqual([]);
    });

    it('removes a saved listing that has since been suspended, so it does not stay in the list', async () => {
      await start();
      const hostToken = await host();
      const travellerToken = await traveller();
      const id = await listingIn(hostToken);
      await save(id, travellerToken);
      await request('POST', `/listings/${id}/suspend`, { token: hostToken });

      expect((await unsave(id, travellerToken)).status).toBe(200);
      expect(await idsOf(travellerToken)).toEqual([]);
    });

    it('refuses a request with no token with 401', async () => {
      await start();
      const reply = await unsave('00000000-0000-4000-8000-000000000000');
      expect(reply.status).toBe(401);
      expect(reply.body).toEqual({ error: 'sign in to remove favourites' });
    });
  });

  describe('the favourites list', () => {
    it('keeps a listing saved before it was suspended or archived, with its state now', async () => {
      await start();
      const hostToken = await host();
      const travellerToken = await traveller();
      const suspended = await listingIn(hostToken, { title: 'Suspended one' });
      const archived = await listingIn(hostToken, { title: 'Archived one' });
      const live = await listingIn(hostToken, { title: 'Live one' });
      await save(suspended, travellerToken);
      await save(archived, travellerToken);
      await save(live, travellerToken);
      await request('POST', `/listings/${suspended}/suspend`, { token: hostToken });
      await request('POST', `/listings/${archived}/archive`, { token: hostToken });

      const list = (await favourites(travellerToken)).body as { id: string; status: string }[];
      expect(list.map(f => [f.id, f.status])).toEqual([
        [live, 'published'],
        [archived, 'archived'],
        [suspended, 'suspended'],
      ]);
    });

    it('shows a listing with the title, city and nightly price it has now', async () => {
      await start();
      const hostToken = await host();
      const travellerToken = await traveller();
      const id = await listingIn(hostToken);
      await save(id, travellerToken);
      await request('PUT', `/listings/${id}`, {
        token: hostToken,
        body: { ...DESCRIPTION, title: 'Renamed', city: 'Porto', nightlyPrice: 15000 },
      });

      const list = await favourites(travellerToken);
      expect(list.body).toEqual([{ id, title: 'Renamed', city: 'Porto', nightlyPrice: 15000, status: 'published' }]);
    });

    it('shows each account its own favourites only', async () => {
      await start();
      const hostToken = await host();
      const first = await traveller();
      const second = await traveller();
      const a = await listingIn(hostToken);
      const b = await listingIn(hostToken);
      await save(a, first);
      await save(b, second);

      expect(await idsOf(first)).toEqual([a]);
      expect(await idsOf(second)).toEqual([b]);
    });

    it('is empty for an account that has saved nothing', async () => {
      await start();
      const travellerToken = await traveller();
      expect(await favourites(travellerToken)).toEqual({ status: 200, body: [] });
    });

    it('refuses a request with no token with 401', async () => {
      await start();
      const reply = await favourites();
      expect(reply.status).toBe(401);
      expect(reply.body).toEqual({ error: 'sign in to read your favourites' });
    });
  });
});
