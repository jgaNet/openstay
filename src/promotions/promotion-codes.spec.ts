import { testDatabaseUrl } from '../testing/test-database';
import { Application, createApplication } from '../app';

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

describe('promotion codes of a listing', () => {
  let app: Application;
  let host: Signed;
  let manager: Signed;
  let viewer: Signed;
  let stranger: Signed;
  let listingId: string;
  let organisation: string;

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

  const createCode = (body: unknown, token = host.token, id = listingId) =>
    send('POST', `/listings/${id}/codes`, body, token);

  beforeEach(async () => {
    app = await createApplication({ databaseUrl: await testDatabaseUrl() });
    await app.start(0);
    host = await signIn('host@example.com', ['host']);
    manager = await signIn('manager@example.com', ['host']);
    viewer = await signIn('viewer@example.com', ['host']);
    stranger = await signIn('stranger@example.com', ['host']);
    listingId = (await send('POST', '/listings', description, host.token)).body.id;
    await send('POST', `/listings/${listingId}/publish`, undefined, host.token);
    organisation = (await send('POST', '/organisations', { name: 'Coastal Stays' }, host.token)).body.id;
    await send(
      'POST',
      `/organisations/${organisation}/members`,
      { email: 'manager@example.com', role: 'manager' },
      host.token,
    );
    await send(
      'POST',
      `/organisations/${organisation}/members`,
      { email: 'viewer@example.com', role: 'viewer' },
      host.token,
    );
    await send('POST', `/listings/${listingId}/move-to-organisation`, { organisationId: organisation }, host.token);
  });

  afterEach(async () => {
    await app.stop();
  });

  it('creates a code, answering with its id, and lists it in capitals with its uses left', async () => {
    const created = await createCode({ code: 'summer10', percent: 10, uses: 3 });
    expect(created.status).toBe(201);
    expect(created.body.id).toEqual(expect.any(String));

    const listed = await send('GET', `/listings/${listingId}/codes`, undefined, host.token);
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual([{ id: created.body.id, code: 'SUMMER10', percent: 10, uses: 3, usesLeft: 3 }]);
  });

  it('lists the codes in the order they were created', async () => {
    await createCode({ code: 'FRIENDS', percent: 5, uses: 1 });
    await createCode({ code: 'RETURN20', percent: 20, uses: 2 });
    await createCode({ code: 'ABCD', percent: 50, uses: 9 });
    const listed = await send('GET', `/listings/${listingId}/codes`, undefined, host.token);
    expect(listed.body.map((code: { code: string }) => code.code)).toEqual(['FRIENDS', 'RETURN20', 'ABCD']);
  });

  it('keeps a code of 4 and of 20 letters and digits, and refuses one of 3 or 21, or with other characters', async () => {
    expect((await createCode({ code: 'abcd', percent: 1, uses: 1 })).status).toBe(201);
    expect((await createCode({ code: 'A1B2C3D4E5F6G7H8I9J0', percent: 1, uses: 1 })).status).toBe(201);
    expect((await createCode({ code: 'abc', percent: 1, uses: 1 })).status).toBe(422);
    expect((await createCode({ code: 'A1B2C3D4E5F6G7H8I9J0K', percent: 1, uses: 1 })).status).toBe(422);
    expect((await createCode({ code: 'SUM-MER', percent: 1, uses: 1 })).status).toBe(422);
    expect((await createCode({ code: 'SUM MER', percent: 1, uses: 1 })).status).toBe(422);
  });

  it('refuses a percentage that is not a whole number from 1 to 50, and uses that is not a whole number from 1', async () => {
    for (const percent of [0, 51, 2.5, -5]) {
      expect((await createCode({ code: 'CODE1', percent, uses: 1 })).status).toBe(422);
    }
    for (const uses of [0, -1, 1.5]) {
      expect((await createCode({ code: 'CODE1', percent: 10, uses })).status).toBe(422);
    }
    expect((await createCode({ code: 'CODE1', percent: 50, uses: 1 })).status).toBe(201);
  });

  it('refuses a body of the wrong JSON type with 400, and a body that is not an object', async () => {
    expect((await createCode({ code: 1234, percent: 10, uses: 1 })).status).toBe(400);
    expect((await createCode({ code: 'CODE1', percent: '10', uses: 1 })).status).toBe(400);
    expect((await createCode({ code: 'CODE1', percent: 10 })).status).toBe(400);
    expect((await createCode(['CODE1'])).status).toBe(400);
  });

  it('keeps one code per listing, whatever its case: a code of the same letters is refused with 409', async () => {
    expect((await createCode({ code: 'Spring', percent: 10, uses: 1 })).status).toBe(201);
    expect((await createCode({ code: 'SPRING', percent: 20, uses: 5 })).status).toBe(409);
    expect((await createCode({ code: 'spring', percent: 20, uses: 5 })).status).toBe(409);

    const other = (await send('POST', '/listings', description, host.token)).body.id;
    expect((await createCode({ code: 'SPRING', percent: 20, uses: 5 }, host.token, other)).status).toBe(201);
  });

  it('lets a manager of the organisation create and list codes, and refuses a viewer and a stranger', async () => {
    expect((await createCode({ code: 'MANAGER', percent: 5, uses: 1 }, manager.token)).status).toBe(201);
    expect((await send('GET', `/listings/${listingId}/codes`, undefined, manager.token)).status).toBe(200);

    expect((await createCode({ code: 'VIEWER', percent: 5, uses: 1 }, viewer.token)).status).toBe(403);
    expect((await send('GET', `/listings/${listingId}/codes`, undefined, viewer.token)).status).toBe(403);
    expect((await createCode({ code: 'STRANGER', percent: 5, uses: 1 }, stranger.token)).status).toBe(403);
    expect((await send('GET', `/listings/${listingId}/codes`, undefined, stranger.token)).status).toBe(403);
  });

  it('answers 401 without a sign-in, and 404 for a listing that does not exist', async () => {
    const anonymous = await send('POST', `/listings/${listingId}/codes`, { code: 'CODE1', percent: 5, uses: 1 });
    expect(anonymous.status).toBe(401);
    expect((await send('GET', `/listings/${listingId}/codes`)).status).toBe(401);
    expect((await createCode({ code: 'CODE1', percent: 5, uses: 1 }, host.token, 'nope')).status).toBe(404);
    expect((await send('GET', '/listings/nope/codes', undefined, host.token)).status).toBe(404);
  });

  it('answers 404 to a draft listing its host does not stand to, and refuses codes on an archived listing', async () => {
    const draft = (await send('POST', '/listings', description, host.token)).body.id;
    expect((await send('GET', `/listings/${draft}/codes`, undefined, stranger.token)).status).toBe(404);

    await send('POST', `/listings/${listingId}/archive`, undefined, host.token);
    expect((await createCode({ code: 'LATE1', percent: 5, uses: 1 })).status).toBe(409);
    expect((await send('GET', `/listings/${listingId}/codes`, undefined, host.token)).status).toBe(200);
  });
});
