import { createApplication, Application } from '../app';
import { openFixture, testDatabase } from '../testing/database';

const PASSWORD = 'correct horse';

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

async function signUp(app: Application, email: string, language?: unknown): Promise<{ id: string; token: string }> {
  const body: Record<string, unknown> = { email, password: PASSWORD, roles: ['traveller'] };
  if (language !== undefined) body.language = language;
  const created = await send(app, 'POST', '/accounts', body);
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const signedIn = await send(app, 'POST', '/accounts/login', { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  return { id, token: ((await signedIn.json()) as { token: string }).token };
}

async function languageOf(app: Application, token: string): Promise<string> {
  const response = await send(app, 'GET', '/accounts/me', undefined, token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { language: string }).language;
}

describe('an account’s language', () => {
  it('is en until set, and the account reads it on its own record', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    expect(await languageOf(app, ada.token)).toBe('en');
  });

  it('an account made before the language was kept is en', async () => {
    const database = await openFixture(databaseUrl);
    // A row written as the schema before this feature wrote it: no language is named, so the column's default applies.
    const id = '11111111-1111-4111-8111-111111111111';
    await database
      .prepare(
        'INSERT INTO accounts (id, email, email_key, password_hash, roles, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(id, 'old@example.com', 'old@example.com', 'x', '["traveller"]', '2025-01-01T00:00:00.000Z');
    const row = (await database.prepare('SELECT language FROM accounts WHERE id = ?').get(id)) as { language: string };
    expect(row.language).toBe('en');
  });

  it('may be given at sign-up, in the form listings keep: the language in lower case, the region in capitals', async () => {
    const app = await start();
    const fr = await signUp(app, 'fr@example.com', 'fr');
    const ja = await signUp(app, 'ja@example.com', 'JA');
    const gb = await signUp(app, 'gb@example.com', 'en-gb');
    const br = await signUp(app, 'br@example.com', 'PT-br');
    expect(await languageOf(app, fr.token)).toBe('fr');
    expect(await languageOf(app, ja.token)).toBe('ja');
    expect(await languageOf(app, gb.token)).toBe('en-GB');
    expect(await languageOf(app, br.token)).toBe('pt-BR');
  });

  it('given as an empty value or as null at sign-up, is refused (422), and no account is made', async () => {
    const app = await start();
    for (const language of ['', null, 'english', 'e', 'en-GBR', 'en_GB', 'en-1', 12, ['en']]) {
      const response = await send(app, 'POST', '/accounts', {
        email: 'refused@example.com',
        password: PASSWORD,
        roles: ['traveller'],
        language,
      });
      expect(response.status).toBe(422);
    }
    // Nothing was made, so the email is still free.
    await signUp(app, 'refused@example.com');
  });

  it('is changed by the account at any time, and answers the language it now has', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');

    const first = await send(app, 'PUT', '/accounts/me/language', { language: 'fr' }, ada.token);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ language: 'fr' });
    expect(await languageOf(app, ada.token)).toBe('fr');

    const second = await send(app, 'PUT', '/accounts/me/language', { language: 'Ja' }, ada.token);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ language: 'ja' });
    expect(await languageOf(app, ada.token)).toBe('ja');

    expect((await send(app, 'PUT', '/accounts/me/language', { language: 'en-gb' }, ada.token)).status).toBe(200);
    expect(await languageOf(app, ada.token)).toBe('en-GB');
  });

  it('a change that is not a tag is refused (422), and the language stays as it was', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com', 'fr');
    for (const body of [
      { language: 'french' },
      { language: 'fr-' },
      { language: '' },
      { language: 7 },
      { language: null },
      {},
    ]) {
      expect((await send(app, 'PUT', '/accounts/me/language', body, ada.token)).status).toBe(422);
    }
    expect(await languageOf(app, ada.token)).toBe('fr');
  });

  it('is set only by the account itself, and needs a signed-in account (401)', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com');
    const grace = await signUp(app, 'grace@example.com');

    expect((await send(app, 'PUT', '/accounts/me/language', { language: 'fr' })).status).toBe(401);
    expect((await send(app, 'PUT', '/accounts/me/language', { language: 'fr' }, 'not-a-token')).status).toBe(401);

    expect((await send(app, 'PUT', '/accounts/me/language', { language: 'fr' }, ada.token)).status).toBe(200);
    expect(await languageOf(app, ada.token)).toBe('fr');
    expect(await languageOf(app, grace.token)).toBe('en');
  });
});
