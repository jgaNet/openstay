import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const DESCRIPTION = {
  title: 'Harbour loft',
  city: 'Lisbon',
  capacity: 2,
  nightlyPrice: 10000,
  cleaningFee: 2500,
  cancellationPolicy: 'moderate',
};

interface Account {
  id: string;
  email: string;
  token: string;
}

interface PromotionCodeRow {
  id: string;
  code: string;
  percent: number;
  uses: number;
  usesLeft: number;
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

const host = (app: Application) => account(app, 'host@example.com', ['host']);
const traveller = (app: Application) => account(app, 'traveller@example.com', ['traveller']);

/** A published listing of the host; answers its id. */
async function published(app: Application, owner: Account): Promise<string> {
  const created = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);
  return id;
}

/** Gives a code on a listing, checked to be given: its id. */
async function giveCode(
  app: Application,
  giver: Account,
  listingId: string,
  body: { code: string; percent: number; uses: number },
): Promise<string> {
  const response = await send(app, 'POST', `/listings/${listingId}/codes`, body, giver.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

async function codesOf(app: Application, reader: Account, listingId: string): Promise<PromotionCodeRow[]> {
  const response = await send(app, 'GET', `/listings/${listingId}/codes`, undefined, reader.token);
  expect(response.status).toBe(200);
  return (await response.json()) as PromotionCodeRow[];
}

/** An organisation the host creates, with a manager and a viewer brought in, and a listing of the host moved into it. */
async function staffed(app: Application, owner: Account, listingId: string) {
  const manager = await account(app, 'manager@example.com', ['traveller']);
  const viewer = await account(app, 'viewer@example.com', ['traveller']);
  const created = await send(app, 'POST', '/organisations', { name: 'Harbour Co' }, owner.token);
  expect(created.status).toBe(201);
  const { id: orgId } = (await created.json()) as { id: string };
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
    `/listings/${listingId}/move-to-organisation`,
    { organisationId: orgId },
    owner.token,
  );
  expect(moved.status).toBe(200);
  return { manager, viewer };
}

describe('giving a promotion code', () => {
  it('answers the id of the code, which the host gave on the listing', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);

    const response = await send(
      app,
      'POST',
      `/listings/${listingId}/codes`,
      { code: 'SUMMER26', percent: 10, uses: 3 },
      owner.token,
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: expect.any(String) });
  });

  it('lists the codes of a listing in the order they were given, in capitals, with the uses left', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const first = await giveCode(app, owner, listingId, { code: 'summer26', percent: 10, uses: 3 });
    const second = await giveCode(app, owner, listingId, { code: 'Winter', percent: 5, uses: 1 });

    expect(await codesOf(app, owner, listingId)).toEqual([
      { id: first, code: 'SUMMER26', percent: 10, uses: 3, usesLeft: 3 },
      { id: second, code: 'WINTER', percent: 5, uses: 1, usesLeft: 1 },
    ]);
  });

  it('lists no codes for a listing with none given', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);

    expect(await codesOf(app, owner, listingId)).toEqual([]);
  });

  it('accepts a code of 4 to 20 letters and digits, and refuses one of 3 or 21 characters, or with another mark', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const give = (code: string) =>
      send(app, 'POST', `/listings/${listingId}/codes`, { code, percent: 10, uses: 1 }, owner.token);

    expect((await give('ABCD')).status).toBe(201);
    expect((await give('A'.repeat(20))).status).toBe(201);
    expect((await give('ABC')).status).toBe(422);
    expect((await give('A'.repeat(21))).status).toBe(422);
    expect((await give('SUMMER-26')).status).toBe(422);
    expect((await give('SUMMER 26')).status).toBe(422);
  });

  it('refuses a percentage outside 1 to 50, and fewer than 1 use, with nothing given', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);

    for (const body of [
      { code: 'SUMMER26', percent: 0, uses: 3 },
      { code: 'SUMMER26', percent: 51, uses: 3 },
      { code: 'SUMMER26', percent: 10, uses: 0 },
    ]) {
      expect((await send(app, 'POST', `/listings/${listingId}/codes`, body, owner.token)).status).toBe(422);
    }
    expect(await codesOf(app, owner, listingId)).toEqual([]);
  });

  it('accepts 1 and 50 per cent, and a code of any number of uses from 1', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);

    await giveCode(app, owner, listingId, { code: 'LOWEST', percent: 1, uses: 1 });
    await giveCode(app, owner, listingId, { code: 'HIGHEST', percent: 50, uses: 1000 });

    expect((await codesOf(app, owner, listingId)).map(c => [c.code, c.percent, c.usesLeft])).toEqual([
      ['LOWEST', 1, 1],
      ['HIGHEST', 50, 1000],
    ]);
  });

  it('refuses a code the listing already has, in any capitals, and keeps the first', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    await giveCode(app, owner, listingId, { code: 'SUMMER26', percent: 10, uses: 3 });

    const again = await send(
      app,
      'POST',
      `/listings/${listingId}/codes`,
      { code: 'summer26', percent: 20, uses: 9 },
      owner.token,
    );
    expect(again.status).toBe(409);
    expect(await codesOf(app, owner, listingId)).toEqual([
      { id: expect.any(String), code: 'SUMMER26', percent: 10, uses: 3, usesLeft: 3 },
    ]);
  });

  it('lets two listings each have the same code', async () => {
    const app = await start();
    const owner = await host(app);
    const first = await published(app, owner);
    const second = await published(app, owner);

    await giveCode(app, owner, first, { code: 'SUMMER26', percent: 10, uses: 3 });
    await giveCode(app, owner, second, { code: 'SUMMER26', percent: 15, uses: 2 });

    expect((await codesOf(app, owner, first))[0]).toMatchObject({ percent: 10, usesLeft: 3 });
    expect((await codesOf(app, owner, second))[0]).toMatchObject({ percent: 15, usesLeft: 2 });
  });

  it('refuses a traveller who does not host the listing (403), and an unknown listing (404)', async () => {
    const app = await start();
    const owner = await host(app);
    const guest = await traveller(app);
    const listingId = await published(app, owner);
    const body = { code: 'SUMMER26', percent: 10, uses: 3 };

    expect((await send(app, 'POST', `/listings/${listingId}/codes`, body, guest.token)).status).toBe(403);
    expect((await send(app, 'GET', `/listings/${listingId}/codes`, undefined, guest.token)).status).toBe(403);
    const unknown = '00000000-0000-4000-8000-000000000000';
    expect((await send(app, 'POST', `/listings/${unknown}/codes`, body, owner.token)).status).toBe(404);
  });

  it('refuses a code on an archived listing (409), which changes no more', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    expect((await send(app, 'POST', `/listings/${listingId}/archive`, undefined, owner.token)).status).toBe(200);

    const response = await send(
      app,
      'POST',
      `/listings/${listingId}/codes`,
      { code: 'SUMMER26', percent: 10, uses: 3 },
      owner.token,
    );
    expect(response.status).toBe(409);
  });

  it('refuses a viewer of its organisation, and lets a manager of it give and read the codes', async () => {
    const app = await start();
    const owner = await host(app);
    const listingId = await published(app, owner);
    const { manager, viewer } = await staffed(app, owner, listingId);
    const body = { code: 'SUMMER26', percent: 10, uses: 3 };

    // A viewer of the organisation may see the listing but may not give or read its codes.
    expect((await send(app, 'POST', `/listings/${listingId}/codes`, body, viewer.token)).status).toBe(403);
    expect((await send(app, 'GET', `/listings/${listingId}/codes`, undefined, viewer.token)).status).toBe(403);

    // A manager gives a code, and both the manager and the host read it.
    const given = await send(app, 'POST', `/listings/${listingId}/codes`, body, manager.token);
    expect(given.status).toBe(201);
    expect((await codesOf(app, manager, listingId)).map(c => c.code)).toEqual(['SUMMER26']);
    expect((await codesOf(app, owner, listingId)).map(c => c.code)).toEqual(['SUMMER26']);
  });
});
