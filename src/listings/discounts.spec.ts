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

describe('discounts for longer stays', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-discounts-'));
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

  const setDiscounts = (id: string, token: string | undefined, body: unknown) =>
    request('PUT', `/listings/${id}/discounts`, { token, body });
  const read = (id: string, token?: string) => request('GET', `/listings/${id}`, { token });

  const NONE = { weeklyPercent: 0, monthlyPercent: 0 };

  describe('setting the discounts', () => {
    it('are 0 until the host sets them, and anyone who sees the listing reads them as 0', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      expect((await read(id)).body.discounts).toEqual(NONE);
      expect((await read(id, await traveller())).body.discounts).toEqual(NONE);
    });

    it('are set together by the host, and answered with the listing', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      const reply = await setDiscounts(id, token, { weeklyPercent: 10, monthlyPercent: 20 });
      expect(reply.status).toBe(200);
      expect(reply.body).toMatchObject({
        id,
        status: 'published',
        discounts: { weeklyPercent: 10, monthlyPercent: 20 },
      });
      expect((await read(id)).body.discounts).toEqual({ weeklyPercent: 10, monthlyPercent: 20 });
    });

    it('are replaced whole by a later set, so 0 switches one off', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setDiscounts(id, token, { weeklyPercent: 10, monthlyPercent: 20 });

      await setDiscounts(id, token, { weeklyPercent: 0, monthlyPercent: 30 });
      expect((await read(id)).body.discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 30 });
    });

    it('may be set on a draft, which only its host can read', async () => {
      await start();
      const token = await host();
      const id = await createdId(token);

      const reply = await setDiscounts(id, token, { weeklyPercent: 5, monthlyPercent: 15 });
      expect(reply.status).toBe(200);
      expect(reply.body.discounts).toEqual({ weeklyPercent: 5, monthlyPercent: 15 });
      expect((await read(id, token)).body.discounts).toEqual({ weeklyPercent: 5, monthlyPercent: 15 });
      expect((await read(id)).status).toBe(404);
    });

    it('takes whole percentages from 0 to 50, both ends included', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      expect((await setDiscounts(id, token, { weeklyPercent: 0, monthlyPercent: 50 })).status).toBe(200);
      expect((await setDiscounts(id, token, { weeklyPercent: 50, monthlyPercent: 0 })).status).toBe(200);
    });

    it('refuses a percentage that is not a whole number from 0 to 50 with 422, and the discounts stay as they were', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setDiscounts(id, token, { weeklyPercent: 10, monthlyPercent: 20 });

      for (const body of [
        { weeklyPercent: 51, monthlyPercent: 0 },
        { weeklyPercent: 0, monthlyPercent: 51 },
        { weeklyPercent: -1, monthlyPercent: 0 },
        { weeklyPercent: 10.5, monthlyPercent: 0 },
        { weeklyPercent: 0, monthlyPercent: 20.01 },
      ]) {
        expect((await setDiscounts(id, token, body)).status).toBe(422);
      }
      expect((await read(id)).body.discounts).toEqual({ weeklyPercent: 10, monthlyPercent: 20 });
    });

    it('refuses a body with a field missing or mistyped with 400', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);

      for (const body of [
        undefined,
        [],
        { weeklyPercent: 10 },
        { monthlyPercent: 10 },
        { weeklyPercent: '10', monthlyPercent: 10 },
        { weeklyPercent: 10, monthlyPercent: null },
      ]) {
        expect((await setDiscounts(id, token, body)).status).toBe(400);
      }
    });

    it('is refused to anyone but the listing’s host, with 403, and to someone who cannot see it, with 404', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      const body = { weeklyPercent: 10, monthlyPercent: 20 };

      expect((await setDiscounts(id, await traveller(), body)).status).toBe(403);
      expect((await setDiscounts(id, await host(), body)).status).toBe(403);
      expect((await setDiscounts(id, undefined, body)).status).toBe(401);
      expect((await read(id)).body.discounts).toEqual(NONE);

      const draft = await createdId(token);
      expect((await setDiscounts(draft, await traveller(), body)).status).toBe(404);
    });

    it('is refused on an archived listing with 409, and sets nothing', async () => {
      await start();
      const token = await host();
      const id = await publishedId(token);
      await setDiscounts(id, token, { weeklyPercent: 10, monthlyPercent: 20 });
      expect((await request('POST', `/listings/${id}/archive`, { token })).status).toBe(200);

      const reply = await setDiscounts(id, token, { weeklyPercent: 0, monthlyPercent: 0 });
      expect(reply.status).toBe(409);
      expect((await read(id, token)).body.discounts).toEqual({ weeklyPercent: 10, monthlyPercent: 20 });
    });
  });
});
