import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';

interface Account {
  id: string;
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

/** An application with no payment provider: the schedule is kept whether or not payments are set up. */
async function start(): Promise<Application> {
  const app = await createApplication({ databaseUrl, jobsIntervalSeconds: 60 });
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
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function account(app: Application, email: string, roles: string[]): Promise<Account> {
  const signedUp = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles });
  expect(signedUp.status).toBe(201);
  const { id } = (await signedUp.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const { token } = (await signedIn.json()) as { token: string };
  return { id, token };
}

async function scheduleOf(app: Application, host: Account): Promise<{ schedule: string; weekday: string | null }> {
  const response = await send(app, 'GET', '/hosts/me/payout-schedule', undefined, host.token);
  expect(response.status).toBe(200);
  return (await response.json()) as { schedule: string; weekday: string | null };
}

describe('the payout schedule of a host', () => {
  it('is daily with no weekday until the host chooses one', async () => {
    const app = await start();
    const host = await account(app, 'host@example.com', ['host']);

    expect(await scheduleOf(app, host)).toEqual({ schedule: 'daily', weekday: null });
  });

  it('is chosen as weekly on a weekday, read back, and replaced by a later choice', async () => {
    const app = await start();
    const host = await account(app, 'host@example.com', ['host']);

    const weekly = await send(
      app,
      'PUT',
      '/hosts/me/payout-schedule',
      { schedule: 'weekly', weekday: 'friday' },
      host.token,
    );
    expect(weekly.status).toBe(200);
    expect(await weekly.json()).toEqual({ schedule: 'weekly', weekday: 'friday' });
    expect(await scheduleOf(app, host)).toEqual({ schedule: 'weekly', weekday: 'friday' });

    const again = await send(
      app,
      'PUT',
      '/hosts/me/payout-schedule',
      { schedule: 'weekly', weekday: 'sunday' },
      host.token,
    );
    expect(again.status).toBe(200);
    expect(await scheduleOf(app, host)).toEqual({ schedule: 'weekly', weekday: 'sunday' });

    const daily = await send(app, 'PUT', '/hosts/me/payout-schedule', { schedule: 'daily' }, host.token);
    expect(daily.status).toBe(200);
    expect(await daily.json()).toEqual({ schedule: 'daily', weekday: null });
    expect(await scheduleOf(app, host)).toEqual({ schedule: 'daily', weekday: null });
  });

  it('is daily with no weekday even when a weekday is sent with it', async () => {
    const app = await start();
    const host = await account(app, 'host@example.com', ['host']);

    const response = await send(
      app,
      'PUT',
      '/hosts/me/payout-schedule',
      { schedule: 'daily', weekday: 'monday' },
      host.token,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ schedule: 'daily', weekday: null });
  });

  it('a weekly schedule names its weekday, which is a day of the week; anything else is refused (400) and changes nothing', async () => {
    const app = await start();
    const host = await account(app, 'host@example.com', ['host']);
    const put = (body: unknown) => send(app, 'PUT', '/hosts/me/payout-schedule', body, host.token);

    expect((await put({ schedule: 'weekly' })).status).toBe(400);
    expect((await put({ schedule: 'weekly', weekday: null })).status).toBe(400);
    expect((await put({ schedule: 'weekly', weekday: 'Friday' })).status).toBe(400);
    expect((await put({ schedule: 'weekly', weekday: 'funday' })).status).toBe(400);
    expect((await put({ schedule: 'daily', weekday: 'funday' })).status).toBe(400);
    expect((await put({ schedule: 'monthly', weekday: 'friday' })).status).toBe(400);
    expect((await put({ weekday: 'friday' })).status).toBe(400);
    expect((await put({ schedule: 'weekly', weekday: 5 })).status).toBe(400);

    expect(await scheduleOf(app, host)).toEqual({ schedule: 'daily', weekday: null });
  });

  it('is each host’s own: a host reads and changes its own schedule only', async () => {
    const app = await start();
    const owner = await account(app, 'host@example.com', ['host']);
    const other = await account(app, 'other@example.com', ['host']);

    await send(app, 'PUT', '/hosts/me/payout-schedule', { schedule: 'weekly', weekday: 'tuesday' }, owner.token);

    expect(await scheduleOf(app, owner)).toEqual({ schedule: 'weekly', weekday: 'tuesday' });
    expect(await scheduleOf(app, other)).toEqual({ schedule: 'daily', weekday: null });
  });

  it('is for a host only: a traveller is refused (403), and no one signed in (401), for both reading and choosing', async () => {
    const app = await start();
    const traveller = await account(app, 'traveller@example.com', ['traveller']);

    expect((await send(app, 'GET', '/hosts/me/payout-schedule', undefined, traveller.token)).status).toBe(403);
    expect((await send(app, 'PUT', '/hosts/me/payout-schedule', { schedule: 'daily' }, traveller.token)).status).toBe(
      403,
    );
    expect((await send(app, 'GET', '/hosts/me/payout-schedule')).status).toBe(401);
    expect((await send(app, 'PUT', '/hosts/me/payout-schedule', { schedule: 'daily' })).status).toBe(401);
  });
});
