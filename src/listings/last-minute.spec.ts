import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 12000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  email: string;
  token: string;
}

let databaseUrl: string;
const started: Application[] = [];

beforeEach(async () => {
  databaseUrl = await testDatabase();
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
});

async function start(): Promise<Application> {
  const app = await createApplication({ databaseUrl });
  await app.start(0);
  started.push(app);
  return app;
}

async function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  return fetch(`${app.address}/${app.apiPrefix}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  const { token } = (await signedIn.json()) as { token: string };
  return { id, email, token };
}

async function listingOf(app: Application, owner: Account): Promise<string> {
  const response = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function declare(app: Application, id: string, body: unknown, token?: string) {
  return send(app, 'PUT', `/listings/${id}/last-minute`, body, token);
}

async function read(app: Application, id: string, token?: string) {
  const response = await send(app, 'GET', `/listings/${id}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as { lastMinute: { withinDays: number; percent: number } | null };
}

describe('the last-minute discount of a listing', () => {
  it('is null until the host sets it', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);

    expect((await read(app, id, owner.token)).lastMinute).toBeNull();
  });

  it('is declared by the host as a whole number of days and a whole percentage, and read on the listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);

    const response = await declare(app, id, { withinDays: 7, percent: 20 }, owner.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id, lastMinute: { withinDays: 7, percent: 20 } });
    expect((await read(app, id, owner.token)).lastMinute).toEqual({ withinDays: 7, percent: 20 });
  });

  it('is read by anyone who sees a published listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
    expect((await declare(app, id, { withinDays: 3, percent: 15 }, owner.token)).status).toBe(200);

    expect((await read(app, id, guest.token)).lastMinute).toEqual({ withinDays: 3, percent: 15 });
  });

  it('can be declared with 0 per cent, and a later declaration replaces the earlier one', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { withinDays: 7, percent: 20 }, owner.token);

    expect((await declare(app, id, { withinDays: 30, percent: 0 }, owner.token)).status).toBe(200);
    expect((await read(app, id, owner.token)).lastMinute).toEqual({ withinDays: 30, percent: 0 });
  });

  it('accepts the bounds: 1 and 30 days, 0 and 50 per cent', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);

    expect((await declare(app, id, { withinDays: 1, percent: 0 }, owner.token)).status).toBe(200);
    expect((await read(app, id, owner.token)).lastMinute).toEqual({ withinDays: 1, percent: 0 });
    expect((await declare(app, id, { withinDays: 30, percent: 50 }, owner.token)).status).toBe(200);
    expect((await read(app, id, owner.token)).lastMinute).toEqual({ withinDays: 30, percent: 50 });
  });

  it.each([
    { withinDays: 0, percent: 10 },
    { withinDays: 31, percent: 10 },
    { withinDays: 7, percent: -1 },
    { withinDays: 7, percent: 51 },
  ])('refuses a value outside its range, and changes nothing: %j', async body => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { withinDays: 5, percent: 10 }, owner.token);

    expect((await declare(app, id, body, owner.token)).status).toBe(422);
    expect((await read(app, id, owner.token)).lastMinute).toEqual({ withinDays: 5, percent: 10 });
  });

  it('refuses a value that is not a whole number, or that is missing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);

    expect((await declare(app, id, { withinDays: '7', percent: 10 }, owner.token)).status).toBe(400);
    expect((await declare(app, id, { withinDays: 7.5, percent: 10 }, owner.token)).status).toBe(400);
    expect((await declare(app, id, { withinDays: 7, percent: 10.5 }, owner.token)).status).toBe(400);
    expect((await declare(app, id, { withinDays: 7 }, owner.token)).status).toBe(400);
    expect((await declare(app, id, {}, owner.token)).status).toBe(400);
    expect((await read(app, id, owner.token)).lastMinute).toBeNull();
  });

  it('is set by the host or a manager of its organisation, and by no one else', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const manager = await account(app, 'manager@example.com', ['host']);
    const viewer = await account(app, 'viewer@example.com', ['host']);
    const other = await account(app, 'other@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    const created = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token);
    expect(created.status).toBe(201);
    const orgId = ((await created.json()) as { id: string }).id;
    for (const [member, role] of [
      [manager, 'manager'],
      [viewer, 'viewer'],
    ] as const) {
      const added = await send(
        app,
        'POST',
        `/organisations/${orgId}/members`,
        { email: member.email, role },
        owner.token,
      );
      expect(added.status).toBe(201);
    }
    const moved = await send(
      app,
      'POST',
      `/listings/${id}/move-to-organisation`,
      { organisationId: orgId },
      owner.token,
    );
    expect(moved.status).toBe(200);
    // Published, so that the others can see the listing and are refused for their standing, not hidden as a 404.
    expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);

    const body = { withinDays: 10, percent: 25 };
    expect((await declare(app, id, body, manager.token)).status).toBe(200);
    expect((await declare(app, id, body, viewer.token)).status).toBe(403);
    expect((await declare(app, id, body, other.token)).status).toBe(403);
    expect((await declare(app, id, body, guest.token)).status).toBe(403);
    expect((await declare(app, id, body)).status).toBe(401);
    expect((await read(app, id, owner.token)).lastMinute).toEqual({ withinDays: 10, percent: 25 });
  });

  it('is refused for an archived listing, which stays as it was', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { withinDays: 7, percent: 20 }, owner.token);
    await send(app, 'POST', `/listings/${id}/archive`, undefined, owner.token);

    expect((await declare(app, id, { withinDays: 2, percent: 5 }, owner.token)).status).toBe(409);
    expect((await read(app, id, owner.token)).lastMinute).toEqual({ withinDays: 7, percent: 20 });
  });

  it('answers 404 for a listing that does not exist', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    expect((await declare(app, 'no-such-listing', { withinDays: 7, percent: 10 }, owner.token)).status).toBe(404);
  });
});
