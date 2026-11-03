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

describe('promotion codes of a listing', () => {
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

  let accountCount = 0;
  async function accountWith(roles: string[]): Promise<{ token: string; email: string }> {
    const email = `user${++accountCount}@example.com`;
    const signedUp = await request('POST', '/accounts', { body: { email, password: 'correct horse', roles } });
    expect(signedUp.status).toBe(201);
    const signedIn = await request('POST', '/accounts/login', { body: { email, password: 'correct horse' } });
    return { token: signedIn.body.token as string, email };
  }

  async function listingOf(token: string, publish = true): Promise<string> {
    const created = await request('POST', '/listings', { token, body: DESCRIPTION });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    if (publish) {
      expect((await request('POST', `/listings/${id}/publish`, { token })).status).toBe(200);
    }
    return id;
  }

  const createCode = (listing: string, token: string, body: unknown) =>
    request('POST', `/listings/${listing}/codes`, { token, body });

  const validCode = { code: 'SUMMER24', percent: 10, uses: 3 };

  it('creates a code on the listing and answers its id', async () => {
    await start();
    const owner = await accountWith(['host']);
    const listing = await listingOf(owner.token);

    const created = await createCode(listing, owner.token, validCode);

    expect(created.status).toBe(201);
    expect(created.body.id).toEqual(expect.any(String));
  });

  it('lists the codes in the order they were created, in capitals, with the uses left', async () => {
    await start();
    const owner = await accountWith(['host']);
    const listing = await listingOf(owner.token);
    const first = await createCode(listing, owner.token, { code: 'friends', percent: 15, uses: 2 });
    const second = await createCode(listing, owner.token, { code: 'Returning20', percent: 20, uses: 5 });

    const listed = await request('GET', `/listings/${listing}/codes`, { token: owner.token });

    expect(listed.status).toBe(200);
    expect(listed.body).toEqual([
      { id: first.body.id, code: 'FRIENDS', percent: 15, uses: 2, usesLeft: 2 },
      { id: second.body.id, code: 'RETURNING20', percent: 20, uses: 5, usesLeft: 5 },
    ]);
  });

  it('lists nothing for a listing with no codes', async () => {
    await start();
    const owner = await accountWith(['host']);
    const listing = await listingOf(owner.token);

    expect((await request('GET', `/listings/${listing}/codes`, { token: owner.token })).body).toEqual([]);
  });

  it('keeps a code of 4 letters and digits, and one of 20, and drops the spaces around it', async () => {
    await start();
    const owner = await accountWith(['host']);
    const listing = await listingOf(owner.token);

    expect((await createCode(listing, owner.token, { code: ' abcd ', percent: 1, uses: 1 })).status).toBe(201);
    expect(
      (await createCode(listing, owner.token, { code: 'A1B2C3D4E5F6G7H8I9J0', percent: 50, uses: 1 })).status,
    ).toBe(201);
    const listed = (await request('GET', `/listings/${listing}/codes`, { token: owner.token })).body;
    expect(listed.map((code: { code: string }) => code.code)).toEqual(['ABCD', 'A1B2C3D4E5F6G7H8I9J0']);
  });

  it('refuses a code that is not 4 to 20 letters and digits, as 422', async () => {
    await start();
    const owner = await accountWith(['host']);
    const listing = await listingOf(owner.token);

    for (const code of ['ABC', 'A'.repeat(21), 'SUM-MER', 'SUM MER', 'ÉTÉ2024', '']) {
      expect((await createCode(listing, owner.token, { ...validCode, code })).status).toBe(422);
    }
  });

  it('refuses a percentage outside 1 to 50, and uses below 1, as 422', async () => {
    await start();
    const owner = await accountWith(['host']);
    const listing = await listingOf(owner.token);

    for (const percent of [0, 51, 10.5]) {
      expect((await createCode(listing, owner.token, { ...validCode, percent })).status).toBe(422);
    }
    for (const uses of [0, -1, 1.5]) {
      expect((await createCode(listing, owner.token, { ...validCode, uses })).status).toBe(422);
    }
  });

  it('refuses a missing or mistyped field as 400', async () => {
    await start();
    const owner = await accountWith(['host']);
    const listing = await listingOf(owner.token);

    expect((await createCode(listing, owner.token, { percent: 10, uses: 3 })).status).toBe(400);
    expect((await createCode(listing, owner.token, { ...validCode, percent: '10' })).status).toBe(400);
    expect((await createCode(listing, owner.token, { ...validCode, code: 12345 })).status).toBe(400);
  });

  it('refuses a code the listing already has, in any case, as 409', async () => {
    await start();
    const owner = await accountWith(['host']);
    const listing = await listingOf(owner.token);
    expect((await createCode(listing, owner.token, validCode)).status).toBe(201);

    expect((await createCode(listing, owner.token, { ...validCode, code: 'summer24', uses: 9 })).status).toBe(409);
    expect((await request('GET', `/listings/${listing}/codes`, { token: owner.token })).body).toHaveLength(1);
  });

  it('lets two listings of one host each have the same code', async () => {
    await start();
    const owner = await accountWith(['host']);
    const first = await listingOf(owner.token);
    const second = await listingOf(owner.token);

    expect((await createCode(first, owner.token, validCode)).status).toBe(201);
    expect((await createCode(second, owner.token, validCode)).status).toBe(201);
  });

  it('lets a manager of the listing’s organisation create and list codes, and refuses a viewer as 403', async () => {
    await start();
    const owner = await accountWith(['host']);
    const manager = await accountWith(['traveller']);
    const viewer = await accountWith(['traveller']);
    const organisation = (
      await request('POST', '/organisations', { token: owner.token, body: { name: 'Harbour Stays' } })
    ).body.id as string;
    expect(
      (
        await request('POST', `/organisations/${organisation}/members`, {
          token: owner.token,
          body: { email: manager.email, role: 'manager' },
        })
      ).status,
    ).toBeLessThan(300);
    expect(
      (
        await request('POST', `/organisations/${organisation}/members`, {
          token: owner.token,
          body: { email: viewer.email, role: 'viewer' },
        })
      ).status,
    ).toBeLessThan(300);
    const listing = await listingOf(owner.token);
    expect(
      (
        await request('POST', `/listings/${listing}/move-to-organisation`, {
          token: owner.token,
          body: { organisationId: organisation },
        })
      ).status,
    ).toBe(200);

    expect((await createCode(listing, manager.token, validCode)).status).toBe(201);
    expect((await request('GET', `/listings/${listing}/codes`, { token: manager.token })).body).toHaveLength(1);
    expect((await createCode(listing, viewer.token, { ...validCode, code: 'OTHER1' })).status).toBe(403);
    expect((await request('GET', `/listings/${listing}/codes`, { token: viewer.token })).status).toBe(403);
  });

  it('refuses anyone else as 403 on a published listing, and as 404 on a draft they cannot see', async () => {
    await start();
    const owner = await accountWith(['host']);
    const stranger = await accountWith(['traveller']);
    const published = await listingOf(owner.token);
    const draft = await listingOf(owner.token, false);

    expect((await createCode(published, stranger.token, validCode)).status).toBe(403);
    expect((await request('GET', `/listings/${published}/codes`, { token: stranger.token })).status).toBe(403);
    expect((await createCode(draft, stranger.token, validCode)).status).toBe(404);
    expect((await request('GET', `/listings/${draft}/codes`, { token: stranger.token })).status).toBe(404);
  });

  it('refuses a request with no token as 401, and an unknown listing as 404', async () => {
    await start();
    const owner = await accountWith(['host']);

    expect((await createCode(await listingOf(owner.token), 'not-a-token', validCode)).status).toBe(401);
    expect((await createCode('11111111-1111-1111-1111-111111111111', owner.token, validCode)).status).toBe(404);
    expect(
      (await request('GET', '/listings/11111111-1111-1111-1111-111111111111/codes', { token: owner.token })).status,
    ).toBe(404);
  });

  it('refuses a new code on an archived listing as 409', async () => {
    await start();
    const owner = await accountWith(['host']);
    const listing = await listingOf(owner.token, false);
    expect((await request('POST', `/listings/${listing}/archive`, { token: owner.token })).status).toBe(200);

    expect((await createCode(listing, owner.token, validCode)).status).toBe(409);
  });
});
