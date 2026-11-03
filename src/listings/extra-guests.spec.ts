import { Application, createApplication } from '../app';
import { newTestDatabase, TestDatabase } from '../test-database';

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

describe('the fee for extra guests', () => {
  let testDatabase: TestDatabase;
  let app: Application | undefined;

  beforeEach(async () => {
    testDatabase = await newTestDatabase();
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    await testDatabase.drop();
  });

  async function start(): Promise<Application> {
    app = await createApplication({ databaseUrl: testDatabase.url });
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

  /** Signs up an account with these roles and returns its id and a token for it. */
  async function accountWith(email: string, roles: string[]): Promise<{ id: string; email: string; token: string }> {
    const signedUp = await request('POST', '/accounts', {
      body: { email, password: 'correct horse', roles },
    });
    expect(signedUp.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return { id: signedUp.body.id as string, email, token: signedIn.body.token as string };
  }

  // Each call signs up a new account, so a test may ask for as many as it needs.
  let accountCount = 0;
  const host = () => accountWith(`host${++accountCount}@example.com`, ['host']);
  const traveller = () => accountWith(`trav${++accountCount}@example.com`, ['traveller']);

  /** Creates a draft for `token` and returns its id. */
  async function createdId(token: string, overrides: Record<string, unknown> = {}): Promise<string> {
    const reply = await request('POST', '/listings', { token, body: { ...DESCRIPTION, ...overrides } });
    expect(reply.status).toBe(201);
    return reply.body.id as string;
  }

  /** Creates a listing for `token`, publishes it and returns its id. */
  async function publishedId(token: string): Promise<string> {
    const id = await createdId(token);
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  const setExtraGuests = (id: string, token: string | undefined, body: unknown) =>
    request('PUT', `/listings/${id}/extra-guests`, { token, body });
  const read = (id: string, token?: string) => request('GET', `/listings/${id}`, { token });

  const body = (fromGuests: number, perGuestPerNight: number) => ({ fromGuests, perGuestPerNight });

  describe('setting the fee', () => {
    it('is null until the host sets it, and anyone who sees the listing reads it as null', async () => {
      await start();
      const token = (await host()).token;
      const id = await publishedId(token);

      expect((await read(id)).body.extraGuests).toBeNull();
      expect((await read(id, (await traveller()).token)).body.extraGuests).toBeNull();
    });

    it('is set together by the host, and answered with the listing', async () => {
      await start();
      const token = (await host()).token;
      const id = await publishedId(token);

      const reply = await setExtraGuests(id, token, body(2, 1500));
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({
        id,
        status: 'published',
        extraGuests: { fromGuests: 2, perGuestPerNight: 1500 },
      });
      expect((await read(id)).body.extraGuests).toEqual({ fromGuests: 2, perGuestPerNight: 1500 });
    });

    it('is replaced whole by a later set, and a fee of 0 is kept as set', async () => {
      await start();
      const token = (await host()).token;
      const id = await publishedId(token);
      await setExtraGuests(id, token, body(2, 1500));

      await setExtraGuests(id, token, body(4, 0));
      expect((await read(id)).body.extraGuests).toEqual({ fromGuests: 4, perGuestPerNight: 0 });
    });

    it('may be set on a draft, which only its host can read', async () => {
      await start();
      const token = (await host()).token;
      const id = await createdId(token);

      const reply = await setExtraGuests(id, token, body(1, 500));
      expect(reply.status).toBe(200);
      expect((await read(id, token)).body.extraGuests).toEqual({ fromGuests: 1, perGuestPerNight: 500 });
      expect((await read(id)).status).toBe(404);
    });

    it('takes fromGuests from 1 to 20, both ends included', async () => {
      await start();
      const token = (await host()).token;
      const id = await publishedId(token);

      expect((await setExtraGuests(id, token, body(1, 0))).status).toBe(200);
      expect((await setExtraGuests(id, token, body(20, 0))).status).toBe(200);
    });

    it('refuses values not allowed with 422, and the fee stays as it was', async () => {
      await start();
      const token = (await host()).token;
      const id = await publishedId(token);
      await setExtraGuests(id, token, body(2, 1500));

      for (const values of [body(0, 1500), body(21, 1500), body(2.5, 1500), body(2, -1), body(2, 1500.5)]) {
        expect((await setExtraGuests(id, token, values)).status).toBe(422);
      }
      expect((await read(id)).body.extraGuests).toEqual({ fromGuests: 2, perGuestPerNight: 1500 });
    });

    it('refuses a body with a field missing or mistyped with 400', async () => {
      await start();
      const token = (await host()).token;
      const id = await publishedId(token);

      for (const value of [
        undefined,
        [],
        { fromGuests: 2 },
        { perGuestPerNight: 1500 },
        { fromGuests: '2', perGuestPerNight: 1500 },
        { fromGuests: 2, perGuestPerNight: null },
      ]) {
        expect((await setExtraGuests(id, token, value)).status).toBe(400);
      }
    });

    it('is refused to anyone but the listing’s host or a manager of its organisation, with 403, and to someone who cannot see it, with 404', async () => {
      await start();
      const owner = await host();
      const id = await publishedId(owner.token);
      const values = body(2, 1500);

      expect((await setExtraGuests(id, (await traveller()).token, values)).status).toBe(403);
      expect((await setExtraGuests(id, (await host()).token, values)).status).toBe(403);
      expect((await setExtraGuests(id, undefined, values)).status).toBe(401);
      expect((await read(id)).body.extraGuests).toBeNull();

      const draft = await createdId(owner.token);
      expect((await setExtraGuests(draft, (await traveller()).token, values)).status).toBe(404);
    });

    it('is set by a manager of the organisation the listing belongs to, and not by a viewer of it', async () => {
      await start();
      const owner = await host();
      const manager = await host();
      const viewer = await host();
      const created = await request('POST', '/organisations', { token: owner.token, body: { name: 'Harbour Stays' } });
      expect(created.status).toBe(201);
      const organisation = created.body.id as string;
      for (const [member, role] of [
        [manager, 'manager'],
        [viewer, 'viewer'],
      ] as const) {
        const added = await request('POST', `/organisations/${organisation}/members`, {
          token: owner.token,
          body: { email: member.email, role },
        });
        expect(added.status).toBeLessThan(300);
      }
      const id = await publishedId(owner.token);
      const moved = await request('POST', `/listings/${id}/move-to-organisation`, {
        token: owner.token,
        body: { organisationId: organisation },
      });
      expect(moved.status).toBe(200);

      expect((await setExtraGuests(id, viewer.token, body(2, 1500))).status).toBe(403);
      expect((await setExtraGuests(id, manager.token, body(3, 900))).status).toBe(200);
      expect((await read(id)).body.extraGuests).toEqual({ fromGuests: 3, perGuestPerNight: 900 });
    });

    it('is refused on an archived listing with 409, and sets nothing', async () => {
      await start();
      const token = (await host()).token;
      const id = await publishedId(token);
      await setExtraGuests(id, token, body(2, 1500));
      expect((await request('POST', `/listings/${id}/archive`, { token })).status).toBe(200);

      const reply = await setExtraGuests(id, token, body(4, 0));
      expect(reply.status).toBe(409);
      expect((await read(id, token)).body.extraGuests).toEqual({ fromGuests: 2, perGuestPerNight: 1500 });
    });
  });
});
