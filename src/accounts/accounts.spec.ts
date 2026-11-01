import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, createApplication } from '../app';

interface Reply {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read the JSON they expect
  body: any;
}

describe('accounts', () => {
  let app: Application;

  async function start(databasePath: string): Promise<Application> {
    const started = await createApplication({ databasePath });
    await started.start(0);
    return started;
  }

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
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }

  const signUp = (body: unknown) => send('POST', '/accounts', body);
  const logIn = (email: string, password: string) => send('POST', '/accounts/login', { email, password });
  const me = (token?: string) => send('GET', '/accounts/me', undefined, token);

  const valid = { email: 'ada@example.com', password: 'correct horse', roles: ['traveller'] };

  beforeEach(async () => {
    app = await start(':memory:');
  });

  afterEach(async () => {
    await app.stop();
  });

  describe('signing up', () => {
    it('creates an account with the roles given and answers its id', async () => {
      const reply = await signUp({ ...valid, roles: ['traveller', 'host'] });
      expect(reply.status).toBe(201);
      expect(reply.body.id).toEqual(expect.any(String));
    });

    it('gives each account its own id', async () => {
      const first = await signUp(valid);
      const second = await signUp({ ...valid, email: 'grace@example.com' });
      expect(first.body.id).not.toBe(second.body.id);
    });

    it('refuses an email that is not an email', async () => {
      for (const email of ['ada', 'ada@example', 'ada example@x.com', '@example.com', 'ada@@example.com']) {
        expect((await signUp({ ...valid, email })).status).toBe(422);
      }
    });

    it('refuses a password shorter than 8 characters', async () => {
      expect((await signUp({ ...valid, password: 'short77' })).status).toBe(422);
      expect((await signUp({ ...valid, password: 'exactly8' })).status).toBe(201);
    });

    it('refuses no roles or an unknown role, and accepts a role given twice', async () => {
      expect((await signUp({ ...valid, roles: [] })).status).toBe(422);
      expect((await signUp({ ...valid, roles: ['admin'] })).status).toBe(422);
      expect((await signUp({ ...valid, roles: ['traveller', 'landlord'] })).status).toBe(422);
      expect((await signUp({ ...valid, roles: ['host', 'host'] })).status).toBe(201);
    });

    it('refuses a body missing a field, or a field of the wrong type, with 400', async () => {
      expect((await signUp({ password: valid.password, roles: valid.roles })).status).toBe(400);
      expect((await signUp({ email: valid.email, roles: valid.roles })).status).toBe(400);
      expect((await signUp({ email: valid.email, password: valid.password })).status).toBe(400);
      expect((await signUp({ ...valid, email: 42 })).status).toBe(400);
      expect((await signUp({ ...valid, password: 12345678 })).status).toBe(400);
      expect((await signUp({ ...valid, roles: 'traveller' })).status).toBe(400);
      expect((await signUp({ ...valid, roles: [1] })).status).toBe(400);
      expect((await signUp(['not', 'an', 'object'])).status).toBe(400);
    });

    it('refuses an email already used, whatever its case, with 409', async () => {
      expect((await signUp(valid)).status).toBe(201);
      expect((await signUp({ ...valid, roles: ['host'] })).status).toBe(409);
      expect((await signUp({ ...valid, email: 'ADA@Example.com' })).status).toBe(409);
    });
  });

  describe('signing in', () => {
    beforeEach(async () => {
      await signUp(valid);
    });

    it('answers a token for the right email and password, in any case of the email', async () => {
      const reply = await logIn(valid.email, valid.password);
      expect(reply.status).toBe(200);
      expect(reply.body.token).toEqual(expect.any(String));
      expect((await logIn('ADA@example.com', valid.password)).status).toBe(200);
    });

    it('refuses a wrong password and an unknown email with the same answer', async () => {
      const wrongPassword = await logIn(valid.email, 'wrong password');
      const unknownEmail = await logIn('nobody@example.com', valid.password);
      expect(wrongPassword.status).toBe(401);
      expect(unknownEmail.status).toBe(401);
      expect(unknownEmail.body).toEqual(wrongPassword.body);
      expect(wrongPassword.body.token).toBeUndefined();
    });

    it('refuses a body missing a field with 400', async () => {
      expect((await send('POST', '/accounts/login', { email: valid.email })).status).toBe(400);
      expect((await send('POST', '/accounts/login', { email: valid.email, password: 1 })).status).toBe(400);
    });

    it('gives a different token at each sign-in', async () => {
      const first = await logIn(valid.email, valid.password);
      const second = await logIn(valid.email, valid.password);
      expect(first.body.token).not.toBe(second.body.token);
    });
  });

  describe('reading the signed-in account', () => {
    it('answers the account of the token, and only that one', async () => {
      const ada = await signUp(valid);
      const grace = await signUp({ email: 'grace@example.com', password: 'another pass', roles: ['host'] });
      const adaToken = (await logIn(valid.email, valid.password)).body.token;
      const graceToken = (await logIn('grace@example.com', 'another pass')).body.token;

      expect(await me(adaToken)).toEqual({
        status: 200,
        body: { id: ada.body.id, email: valid.email, roles: ['traveller'] },
      });
      expect((await me(graceToken)).body.id).toBe(grace.body.id);
    });

    it('refuses a request with no token, a made-up token, or a token not sent as a bearer, with 401', async () => {
      await signUp(valid);
      const token = (await logIn(valid.email, valid.password)).body.token;
      expect((await me()).status).toBe(401);
      expect((await me('made-up-token')).status).toBe(401);
      expect((await send('GET', '/accounts/me', undefined, undefined)).status).toBe(401);

      const response = await fetch(`${app.address}/${app.apiPrefix}/accounts/me`, {
        headers: { authorization: `Basic ${token}` },
      });
      expect(response.status).toBe(401);
    });
  });

  describe('keeping what it knows', () => {
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'openstay-'));
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it('finds the accounts, sessions and emails again after a restart on the same file', async () => {
      const databasePath = join(dir, 'openstay.db');
      await app.stop();

      app = await start(databasePath);
      const created = await signUp({ ...valid, roles: ['host', 'traveller'] });
      const token = (await logIn(valid.email, valid.password)).body.token;
      await app.stop();

      app = await start(databasePath);
      expect(await me(token)).toEqual({
        status: 200,
        body: { id: created.body.id, email: valid.email, roles: ['host', 'traveller'] },
      });
      expect((await logIn(valid.email, valid.password)).status).toBe(200);
      expect((await signUp(valid)).status).toBe(409);
    });
  });
});
