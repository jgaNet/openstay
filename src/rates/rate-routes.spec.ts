import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';
const ADMIN = 'admin@example.com';

interface Account {
  id: string;
  token: string;
}

interface Entry {
  id: string;
  at: string;
  adminId: string;
  action: string;
  subjectId: string;
  note: string | null;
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
  const app = await createApplication({ databaseUrl, adminEmails: ADMIN });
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

async function read(app: Application): Promise<{ base: string; rates: Record<string, number> }> {
  const response = await send(app, 'GET', '/rates');
  expect(response.status).toBe(200);
  return (await response.json()) as { base: string; rates: Record<string, number> };
}

describe('reading the rates', () => {
  it('answers base EUR and no rates until an administrator sets them, to anyone', async () => {
    const app = await start();
    expect(await read(app)).toEqual({ base: 'EUR', rates: {} });
  });
});

describe('setting the rates', () => {
  it('is for an administrator alone: anyone signed out is refused (401), anyone else (403), and nothing is set', async () => {
    const app = await start();
    const guest = await account(app, 'guest@example.com', ['traveller']);
    const body = { base: 'EUR', rates: { GBP: 0.85 } };

    expect((await send(app, 'PUT', '/admin/rates', body)).status).toBe(401);
    expect((await send(app, 'PUT', '/admin/rates', body, guest.token)).status).toBe(403);
    expect(await read(app)).toEqual({ base: 'EUR', rates: {} });
  });

  it('is kept and read back: an administrator sets GBP, CHF and JPY, and anyone reads them', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['host']);

    const set = await send(
      app,
      'PUT',
      '/admin/rates',
      { base: 'EUR', rates: { GBP: 0.85, CHF: 0.95, JPY: 160 } },
      admin.token,
    );
    expect(set.status).toBe(200);
    expect(await set.json()).toEqual({ base: 'EUR', rates: { CHF: 0.95, GBP: 0.85, JPY: 160 } });
    expect(await read(app)).toEqual({ base: 'EUR', rates: { CHF: 0.95, GBP: 0.85, JPY: 160 } });
  });

  it('replaces all the rates: a currency left out of the new set has no rate', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['host']);
    await send(app, 'PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.85, CHF: 0.95, JPY: 160 } }, admin.token);

    const replaced = await send(app, 'PUT', '/admin/rates', { base: 'EUR', rates: { JPY: 150.5 } }, admin.token);
    expect(replaced.status).toBe(200);
    expect(await read(app)).toEqual({ base: 'EUR', rates: { JPY: 150.5 } });

    expect((await send(app, 'PUT', '/admin/rates', { base: 'EUR', rates: {} }, admin.token)).status).toBe(200);
    expect(await read(app)).toEqual({ base: 'EUR', rates: {} });
  });

  it('is refused (422) for a base other than EUR, a rate for another currency, or a rate that is not valid, and nothing changes', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['host']);
    await send(app, 'PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.85 } }, admin.token);
    const refused = [
      { base: 'GBP', rates: { JPY: 160 } },
      { base: 'EUR', rates: { EUR: 1 } },
      { base: 'EUR', rates: { USD: 1.1 } },
      { base: 'EUR', rates: { gbp: 0.85 } },
      { base: 'EUR', rates: { JPY: 0 } },
      { base: 'EUR', rates: { JPY: -160 } },
      { base: 'EUR', rates: { JPY: '160' } },
      { base: 'EUR', rates: { CHF: 0.1234567 } },
      { base: 'EUR', rates: { GBP: null } },
    ];
    for (const body of refused) {
      const response = await send(app, 'PUT', '/admin/rates', body, admin.token);
      expect(response.status).toBe(422);
    }
    expect(await read(app)).toEqual({ base: 'EUR', rates: { GBP: 0.85 } });
  });

  it('is refused (400) when the base or the rates are missing', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['host']);
    expect((await send(app, 'PUT', '/admin/rates', { rates: { GBP: 0.85 } }, admin.token)).status).toBe(400);
    expect((await send(app, 'PUT', '/admin/rates', { base: 'EUR' }, admin.token)).status).toBe(400);
  });
});

describe('the audit log of the rates', () => {
  async function entries(app: Application, token: string): Promise<Entry[]> {
    const response = await send(app, 'GET', '/admin/audit?subjectId=rates', undefined, token);
    expect(response.status).toBe(200);
    return (await response.json()) as Entry[];
  }

  it('has an entry for each setting, oldest first, and none for a refused setting', async () => {
    const app = await start();
    const admin = await account(app, ADMIN, ['host']);

    await send(app, 'PUT', '/admin/rates', { base: 'EUR', rates: { GBP: 0.85 } }, admin.token);
    await send(app, 'PUT', '/admin/rates', { base: 'EUR', rates: { USD: 1 } }, admin.token);
    await send(app, 'PUT', '/admin/rates', { base: 'EUR', rates: { JPY: 160 } }, admin.token);

    const found = await entries(app, admin.token);
    expect(found).toHaveLength(2);
    for (const entry of found) {
      expect(entry).toMatchObject({ action: 'rates-set', subjectId: 'rates', adminId: admin.id, note: null });
    }
    expect(found[0].at <= found[1].at).toBe(true);
  });
});
