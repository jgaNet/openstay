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

describe('the last-minute discount', () => {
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

  /** Signs up an account with these roles and returns a token for it. */
  async function accountWith(email: string, roles: string[]): Promise<string> {
    const signedUp = await request('POST', '/accounts', {
      body: { email, password: 'correct horse', roles },
    });
    expect(signedUp.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return signedIn.body.token as string;
  }

  // Each call signs up a new account, so a test may ask for as many as it needs.
  let accountCount = 0;
  const host = () => accountWith(`host${++accountCount}@example.com`, ['host']);
  const traveller = () => accountWith(`trav${++accountCount}@example.com`, ['traveller']);

  /** Creates a draft for `token` and returns its id. */
  async function createdId(token: string): Promise<string> {
    const reply = await request('POST', '/listings', { token, body: DESCRIPTION });
    expect(reply.status).toBe(201);
    return reply.body.id as string;
  }

  /** Creates a listing for `token`, publishes it and returns its id. */
  async function publishedId(token: string): Promise<string> {
    const id = await createdId(token);
    expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    return id;
  }

  const setLastMinute = (id: string, token: string | undefined, body: unknown) =>
    request('PUT', `/listings/${id}/last-minute`, { token, body });
  const read = (id: string, token?: string) => request('GET', `/listings/${id}`, { token });

  describe('setting the discount', () => {
    it('is null until the host sets it, and anyone who sees the listing reads it as null', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      expect((await read(id)).body.lastMinute).toBeNull();
      expect((await read(id, await traveller())).body.lastMinute).toBeNull();
    });

    it('is set together by the host, and answered with the listing', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      const reply = await setLastMinute(id, token, { withinDays: 3, percent: 20 });
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({ id, status: 'published', lastMinute: { withinDays: 3, percent: 20 } });
      expect((await read(id)).body.lastMinute).toEqual({ withinDays: 3, percent: 20 });
    });

    it('is replaced whole by a later set, and a percentage of 0 keeps the window but gives no discount', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setLastMinute(id, token, { withinDays: 3, percent: 20 });

      await setLastMinute(id, token, { withinDays: 10, percent: 0 });
      expect((await read(id)).body.lastMinute).toEqual({ withinDays: 10, percent: 0 });
    });

    it('may be set on a draft, which only its host can read', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);

      const reply = await setLastMinute(id, token, { withinDays: 7, percent: 15 });
      expect(reply.status).toBe(200);
      expect((await read(id, token)).body.lastMinute).toEqual({ withinDays: 7, percent: 15 });
      expect((await read(id)).status).toBe(404);
    });

    it('takes whole days from 1 to 30 and whole percentages from 0 to 50, both ends included', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      expect((await setLastMinute(id, token, { withinDays: 1, percent: 0 })).status).toBe(200);
      expect((await setLastMinute(id, token, { withinDays: 30, percent: 50 })).status).toBe(200);
    });

    it('refuses a value that is not a whole number of days from 1 to 30, or a percentage from 0 to 50, with 422, and keeps what was set', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setLastMinute(id, token, { withinDays: 3, percent: 20 });

      for (const body of [
        { withinDays: 0, percent: 10 },
        { withinDays: 31, percent: 10 },
        { withinDays: 2.5, percent: 10 },
        { withinDays: 3, percent: 51 },
        { withinDays: 3, percent: -1 },
        { withinDays: 3, percent: 10.5 },
      ]) {
        expect((await setLastMinute(id, token, body)).status).toBe(422);
      }
      expect((await read(id)).body.lastMinute).toEqual({ withinDays: 3, percent: 20 });
    });

    it('refuses a body with a field missing or mistyped with 400', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      for (const body of [
        undefined,
        [],
        { withinDays: 3 },
        { percent: 10 },
        { withinDays: '3', percent: 10 },
        { withinDays: 3, percent: null },
      ]) {
        expect((await setLastMinute(id, token, body)).status).toBe(400);
      }
      expect((await read(id)).body.lastMinute).toBeNull();
    });

    it('is refused to anyone but the listing’s host, with 403, and to someone who cannot see a draft, with 404', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      const body = { withinDays: 3, percent: 20 };

      expect((await setLastMinute(id, await traveller(), body)).status).toBe(403);
      expect((await setLastMinute(id, await host(), body)).status).toBe(403);
      expect((await setLastMinute(id, undefined, body)).status).toBe(401);
      expect((await read(id)).body.lastMinute).toBeNull();

      const draft = await createdId(token);
      expect((await setLastMinute(draft, await traveller(), body)).status).toBe(404);
    });

    it('is refused on an archived listing with 409, and sets nothing', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setLastMinute(id, token, { withinDays: 3, percent: 20 });
      expect((await request('POST', `/listings/${id}/archive`, { token })).status).toBe(200);

      const reply = await setLastMinute(id, token, { withinDays: 9, percent: 0 });
      expect(reply.status).toBe(409);
      expect((await read(id, token)).body.lastMinute).toEqual({ withinDays: 3, percent: 20 });
    });
  });
});
