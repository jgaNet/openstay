import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication, Application } from '../app';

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
  token: string;
}

let directory: string;
const started: Application[] = [];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openstay-discounts-'));
});

afterEach(async () => {
  for (const app of started.splice(0)) {
    await app.stop();
  }
  rmSync(directory, { recursive: true, force: true });
});

async function start(): Promise<Application> {
  const app = await createApplication({ databasePath: join(directory, 'openstay.db') });
  await app.start(0);
  started.push(app);
  return app;
}

function send(app: Application, method: string, path: string, body?: unknown, token?: string) {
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
  return { id, token };
}

async function listingOf(app: Application, owner: Account): Promise<string> {
  const response = await send(app, 'POST', '/listings', DESCRIPTION, owner.token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

function declare(app: Application, id: string, body: unknown, token?: string) {
  return send(app, 'PUT', `/listings/${id}/discounts`, body, token);
}

async function read(app: Application, id: string, token?: string) {
  const response = await send(app, 'GET', `/listings/${id}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as { discounts: { weeklyPercent: number; monthlyPercent: number } };
}

describe('the discounts of a listing', () => {
  it('are both 0 until the host declares them', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    expect((await read(app, id, owner.token)).discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 0 });
  });

  it('are declared by the host, as whole percentages, and read on the listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);

    const response = await declare(app, id, { weeklyPercent: 10, monthlyPercent: 25 }, owner.token);
    expect(response.status).toBe(200);
    expect(((await response.json()) as { discounts: unknown }).discounts).toEqual({
      weeklyPercent: 10,
      monthlyPercent: 25,
    });
    expect((await read(app, id, owner.token)).discounts).toEqual({ weeklyPercent: 10, monthlyPercent: 25 });
  });

  it('can be declared as 0 again, and a later declaration replaces the earlier one', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { weeklyPercent: 10, monthlyPercent: 25 }, owner.token);

    expect((await declare(app, id, { weeklyPercent: 0, monthlyPercent: 5 }, owner.token)).status).toBe(200);
    expect((await read(app, id, owner.token)).discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 5 });
  });

  it('accepts the bounds, 0 and 50', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    expect((await declare(app, id, { weeklyPercent: 0, monthlyPercent: 50 }, owner.token)).status).toBe(200);
    expect((await read(app, id, owner.token)).discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 50 });
  });

  it.each([
    { weeklyPercent: -1, monthlyPercent: 0 },
    { weeklyPercent: 0, monthlyPercent: 51 },
    { weeklyPercent: 101, monthlyPercent: 101 },
  ])('refuses a discount outside 0 to 50 per cent: %j', async body => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { weeklyPercent: 10, monthlyPercent: 10 }, owner.token);

    expect((await declare(app, id, body, owner.token)).status).toBe(422);
    expect((await read(app, id, owner.token)).discounts).toEqual({ weeklyPercent: 10, monthlyPercent: 10 });
  });

  it('refuses a discount that is not a whole percentage, or that is missing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    expect((await declare(app, id, { weeklyPercent: '10', monthlyPercent: 10 }, owner.token)).status).toBe(400);
    expect((await declare(app, id, { weeklyPercent: 10.5, monthlyPercent: 10 }, owner.token)).status).toBe(400);
    expect((await declare(app, id, { weeklyPercent: 10 }, owner.token)).status).toBe(400);
    expect((await declare(app, id, {}, owner.token)).status).toBe(400);
  });

  it('is refused for a traveller, or for a host who does not own the listing', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other@example.com', ['host']);
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const id = await listingOf(app, owner);
    // Published, so that the others can see the listing and are refused for not being its host.
    expect((await send(app, 'POST', `/listings/${id}/publish`, undefined, owner.token)).status).toBe(200);

    const body = { weeklyPercent: 10, monthlyPercent: 10 };
    expect((await declare(app, id, body, guest.token)).status).toBe(403);
    expect((await declare(app, id, body, other.token)).status).toBe(403);
    expect((await declare(app, id, body)).status).toBe(401);
    expect((await read(app, id, owner.token)).discounts).toEqual({ weeklyPercent: 0, monthlyPercent: 0 });
  });

  it('is refused for an archived listing, which stays as it was', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const id = await listingOf(app, owner);
    await declare(app, id, { weeklyPercent: 20, monthlyPercent: 30 }, owner.token);
    await send(app, 'POST', `/listings/${id}/archive`, undefined, owner.token);

    expect((await declare(app, id, { weeklyPercent: 5, monthlyPercent: 5 }, owner.token)).status).toBe(409);
    expect((await read(app, id, owner.token)).discounts).toEqual({ weeklyPercent: 20, monthlyPercent: 30 });
  });

  it('answers 404 for a listing that does not exist', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    expect((await declare(app, 'no-such-listing', { weeklyPercent: 10, monthlyPercent: 10 }, owner.token)).status).toBe(
      404,
    );
  });
});
