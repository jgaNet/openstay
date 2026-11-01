import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  body: unknown;
}

describe('accounts', () => {
  let folder: string;
  let databasePath: string;
  let app: Application | undefined;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'openstay-accounts-'));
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
    { body, token, authorization }: { body?: unknown; token?: string; authorization?: string } = {},
  ): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token !== undefined) {
      headers.authorization = `Bearer ${token}`;
    }
    if (authorization !== undefined) {
      headers.authorization = authorization;
    }
    const response = await fetch(`${app!.address}/${app!.apiPrefix}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === '' ? undefined : JSON.parse(text) };
  }

  const signUp = (overrides: Record<string, unknown> = {}) =>
    request('POST', '/accounts', {
      body: { email: 'ada@example.com', password: 'correct horse', roles: ['traveller'], ...overrides },
    });

  async function signIn(email = 'ada@example.com', password = 'correct horse'): Promise<string> {
    const reply = await request('POST', '/accounts/login', { body: { email, password } });
    expect(reply.status).toBe(200);
    return (reply.body as { token: string }).token;
  }

  describe('signing up', () => {
    it('creates an account for a traveller, a host, or both, and answers its id', async () => {
      await start();
      const traveller = await signUp({ email: 'trav@example.com', roles: ['traveller'] });
      const host = await signUp({ email: 'host@example.com', roles: ['host'] });
      const both = await signUp({ email: 'both@example.com', roles: ['traveller', 'host'] });

      expect(traveller.status).toBe(201);
      expect(typeof (traveller.body as { id: unknown }).id).toBe('string');
      expect(new Set([traveller, host, both].map(reply => (reply.body as { id: string }).id)).size).toBe(3);
    });

    it('keeps each role once, in a fixed order', async () => {
      await start();
      const created = await signUp({ roles: ['host', 'traveller', 'host'] });
      const token = await signIn();
      const me = await request('GET', '/accounts/me', { token });
      expect(created.status).toBe(201);
      expect(me.body).toEqual({
        id: (created.body as { id: string }).id,
        email: 'ada@example.com',
        roles: ['traveller', 'host'],
      });
    });

    it.each([
      ['an email without an @', { email: 'ada.example.com' }],
      ['an email without a dot after the @', { email: 'ada@example' }],
      ['an email with a space', { email: 'ada @example.com' }],
      ['a password shorter than 8 characters', { password: 'short' }],
      ['no roles at all', { roles: [] }],
      ['a role that does not exist', { roles: ['guest'] }],
    ])('refuses %s with 422', async (_case, overrides) => {
      await start();
      const reply = await signUp(overrides);
      expect(reply.status).toBe(422);
    });

    it.each([
      ['a missing email', { email: undefined }],
      ['a missing password', { password: undefined }],
      ['missing roles', { roles: undefined }],
      ['an email that is not a string', { email: 42 }],
      ['a password that is not a string', { password: 12345678 }],
      ['roles that are not an array', { roles: 'traveller' }],
      ['roles that are not all strings', { roles: ['traveller', 1] }],
    ])('refuses %s with 400', async (_case, overrides) => {
      await start();
      const reply = await request('POST', '/accounts', {
        body: { email: 'ada@example.com', password: 'correct horse', roles: ['traveller'], ...overrides },
      });
      expect(reply.status).toBe(400);
    });

    it('refuses a body that is not an object with 400', async () => {
      await start();
      expect((await request('POST', '/accounts', { body: ['ada@example.com'] })).status).toBe(400);
      expect((await request('POST', '/accounts', { body: 'hello' })).status).toBe(400);
    });

    it('refuses an email already used, whatever its case, with 409', async () => {
      await start();
      expect((await signUp({ email: 'Ada@Example.com' })).status).toBe(201);
      expect((await signUp({ email: 'ADA@example.com', roles: ['host'] })).status).toBe(409);
      expect((await signUp({ email: 'ada@example.com' })).status).toBe(409);
    });
  });

  describe('signing in', () => {
    it('answers a token for the right password, in any case of the email', async () => {
      await start();
      await signUp({ email: 'Ada@Example.com' });
      const reply = await request('POST', '/accounts/login', {
        body: { email: 'ADA@example.com', password: 'correct horse' },
      });
      expect(reply.status).toBe(200);
      expect(typeof (reply.body as { token: unknown }).token).toBe('string');
    });

    it('refuses a wrong password and an unknown email with the same answer', async () => {
      await start();
      await signUp();
      const wrongPassword = await request('POST', '/accounts/login', {
        body: { email: 'ada@example.com', password: 'wrong horse' },
      });
      const unknownEmail = await request('POST', '/accounts/login', {
        body: { email: 'nobody@example.com', password: 'correct horse' },
      });
      expect(wrongPassword.status).toBe(401);
      expect(unknownEmail).toEqual(wrongPassword);
    });

    it('refuses a sign-in with a field missing or mistyped with 400', async () => {
      await start();
      expect((await request('POST', '/accounts/login', { body: { email: 'ada@example.com' } })).status).toBe(400);
      expect((await request('POST', '/accounts/login', { body: { email: 1, password: 'x' } })).status).toBe(400);
    });
  });

  describe('reading your account', () => {
    it('answers the signed-in account: its id, email and roles', async () => {
      await start();
      const created = await signUp({ roles: ['host'] });
      const token = await signIn();
      const reply = await request('GET', '/accounts/me', { token });
      expect(reply).toEqual({
        status: 200,
        body: { id: (created.body as { id: string }).id, email: 'ada@example.com', roles: ['host'] },
      });
    });

    it('refuses a request with no token with 401', async () => {
      await start();
      await signUp();
      expect((await request('GET', '/accounts/me')).status).toBe(401);
    });

    it('refuses a token that proves nothing with 401', async () => {
      await start();
      await signUp();
      expect((await request('GET', '/accounts/me', { token: 'not-a-real-token' })).status).toBe(401);
      expect((await request('GET', '/accounts/me', { authorization: 'Basic abc' })).status).toBe(401);
    });

    it('answers only the id, email and roles, never the password', async () => {
      await start();
      await signUp();
      const token = await signIn();
      const reply = await request('GET', '/accounts/me', { token });
      expect(Object.keys(reply.body as object).sort()).toEqual(['email', 'id', 'roles']);
    });
  });

  describe('keeping what it is given', () => {
    it('stores no password in plain text', async () => {
      await start();
      await signUp({ password: 'correct horse' });
      await app!.stop();
      app = undefined;

      const raw = new DatabaseSync(databasePath);
      const stored = JSON.stringify(raw.prepare('SELECT * FROM accounts').all());
      raw.close();
      expect(stored).not.toContain('correct horse');
    });

    it('finds every account, and every token, after a restart on the same file', async () => {
      await start();
      await signUp({ email: 'ada@example.com', roles: ['traveller'] });
      const token = await signIn();
      await app!.stop();
      app = undefined;

      await start();
      const me = await request('GET', '/accounts/me', { token });
      expect(me.status).toBe(200);
      expect((me.body as { email: string }).email).toBe('ada@example.com');
      expect((await signUp({ email: 'ada@example.com' })).status).toBe(409);
      expect(
        (await request('POST', '/accounts/login', { body: { email: 'ada@example.com', password: 'correct horse' } }))
          .status,
      ).toBe(200);
    });
  });
});
