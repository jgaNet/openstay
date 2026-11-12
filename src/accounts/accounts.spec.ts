import { createApplication, Application } from '../app';
import { testDatabase } from '../testing/database';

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

async function start(url = databaseUrl): Promise<Application> {
  const app = await createApplication({ databaseUrl: url });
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

async function signUp(app: Application, email: string, roles: string[] = ['traveller'], password = PASSWORD) {
  const response = await send(app, 'POST', '/accounts', { email, password, roles });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string };
}

async function signIn(app: Application, email: string, password = PASSWORD): Promise<string> {
  const response = await send(app, 'POST', '/accounts/login', { email, password });
  expect(response.status).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

describe('signing up', () => {
  it('creates an account with one role and answers its id', async () => {
    const app = await start();
    const { id } = await signUp(app, 'ada@example.com', ['traveller']);
    expect(typeof id).toBe('string');
    expect(id.length).toBeGreaterThan(0);
  });

  it('creates an account with both roles', async () => {
    const app = await start();
    const response = await send(app, 'POST', '/accounts', {
      email: 'both@example.com',
      password: PASSWORD,
      roles: ['traveller', 'host'],
    });
    expect(response.status).toBe(201);
  });

  it('refuses an email already used by an account, whatever its case', async () => {
    const app = await start();
    await signUp(app, 'Grace@Example.com');
    const response = await send(app, 'POST', '/accounts', {
      email: 'grace@example.COM',
      password: PASSWORD,
      roles: ['host'],
    });
    expect(response.status).toBe(409);
  });

  it.each(['no-at-sign.example.com', 'user@nodot', 'user@@example.com', 'two words@example.com', '@example.com'])(
    'refuses %s, which does not look like an email',
    async email => {
      const app = await start();
      const response = await send(app, 'POST', '/accounts', { email, password: PASSWORD, roles: ['host'] });
      expect(response.status).toBe(422);
    },
  );

  it('refuses a password of fewer than 8 characters and accepts one of 8', async () => {
    const app = await start();
    const short = await send(app, 'POST', '/accounts', {
      email: 'a@example.com',
      password: 'sevench',
      roles: ['host'],
    });
    expect(short.status).toBe(422);
    const exact = await send(app, 'POST', '/accounts', {
      email: 'a@example.com',
      password: '12345678',
      roles: ['host'],
    });
    expect(exact.status).toBe(201);
  });

  it('refuses an account with no role', async () => {
    const app = await start();
    const response = await send(app, 'POST', '/accounts', { email: 'a@example.com', password: PASSWORD, roles: [] });
    expect(response.status).toBe(422);
  });

  it('refuses a role that does not exist', async () => {
    const app = await start();
    const response = await send(app, 'POST', '/accounts', {
      email: 'a@example.com',
      password: PASSWORD,
      roles: ['admin'],
    });
    expect(response.status).toBe(422);
  });

  it('answers 400 for a body missing a field', async () => {
    const app = await start();
    const response = await send(app, 'POST', '/accounts', { email: 'a@example.com', roles: ['host'] });
    expect(response.status).toBe(400);
  });

  it('answers 400 for a field of the wrong type, without converting it', async () => {
    const app = await start();
    const number = await send(app, 'POST', '/accounts', {
      email: 'a@example.com',
      password: 12345678,
      roles: ['host'],
    });
    expect(number.status).toBe(400);
    const notList = await send(app, 'POST', '/accounts', { email: 'a@example.com', password: PASSWORD, roles: 'host' });
    expect(notList.status).toBe(400);
  });
});

describe('signing in', () => {
  it('answers a token for the right password, in any case of the email', async () => {
    const app = await start();
    await signUp(app, 'linus@example.com');
    const token = await signIn(app, 'LINUS@example.com');
    expect(token.length).toBeGreaterThan(0);
  });

  it('refuses a wrong password and an unknown email with the same answer', async () => {
    const app = await start();
    await signUp(app, 'linus@example.com');
    const wrongPassword = await send(app, 'POST', '/accounts/login', {
      email: 'linus@example.com',
      password: 'not the password',
    });
    const unknownEmail = await send(app, 'POST', '/accounts/login', {
      email: 'nobody@example.com',
      password: PASSWORD,
    });
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(await wrongPassword.text()).toBe(await unknownEmail.text());
  });

  it('answers 400 when the login body is missing a field', async () => {
    const app = await start();
    const response = await send(app, 'POST', '/accounts/login', { email: 'linus@example.com' });
    expect(response.status).toBe(400);
  });
});

describe('reading one’s own account', () => {
  it('answers the signed-in account, and only that one', async () => {
    const app = await start();
    const ada = await signUp(app, 'ada@example.com', ['traveller']);
    await signUp(app, 'bob@example.com', ['host']);
    const token = await signIn(app, 'ada@example.com');

    const response = await send(app, 'GET', '/accounts/me', undefined, token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      id: ada.id,
      email: 'ada@example.com',
      roles: ['traveller'],
      emailVerified: false,
      twoFactor: false,
      language: 'en',
      // No version of the terms is accepted yet (request 98).
      termsAccepted: null,
    });
  });

  it('answers 401 without a token', async () => {
    const app = await start();
    await signUp(app, 'ada@example.com');
    const response = await send(app, 'GET', '/accounts/me');
    expect(response.status).toBe(401);
  });

  it('answers 401 for a token that proves nothing', async () => {
    const app = await start();
    await signUp(app, 'ada@example.com');
    const response = await send(app, 'GET', '/accounts/me', undefined, 'made-up-token');
    expect(response.status).toBe(401);
  });

  it('answers 401 for a header that is not a bearer token', async () => {
    const app = await start();
    const response = await app.server.inject({
      method: 'GET',
      url: `/${app.apiPrefix}/accounts/me`,
      headers: { authorization: 'Basic dXNlcjpwYXNz' },
    });
    expect(response.statusCode).toBe(401);
  });
});

describe('what the application keeps', () => {
  it('finds every account and every token after a restart on the same file', async () => {
    const first = await start(databaseUrl);
    const { id } = await signUp(first, 'ada@example.com', ['traveller', 'host']);
    const token = await signIn(first, 'ada@example.com');
    await first.stop();
    started.splice(started.indexOf(first), 1);

    const second = await start(databaseUrl);
    const me = await send(second, 'GET', '/accounts/me', undefined, token);
    expect(await me.json()).toEqual({
      id,
      email: 'ada@example.com',
      roles: ['traveller', 'host'],
      emailVerified: false,
      twoFactor: false,
      language: 'en',
      termsAccepted: null,
    });
    await signIn(second, 'ada@example.com');
    const duplicate = await send(second, 'POST', '/accounts', {
      email: 'ADA@example.com',
      password: PASSWORD,
      roles: ['host'],
    });
    expect(duplicate.status).toBe(409);
  });

  it('keeps an account signed up just before the server stopped, with no stop call', async () => {
    const first = await start(databaseUrl);
    await signUp(first, 'late@example.com');

    // The first server is still open, as if it had died: a second one on the same database must still see the account.
    const second = await start(databaseUrl);
    await signIn(second, 'late@example.com');
  });
});
