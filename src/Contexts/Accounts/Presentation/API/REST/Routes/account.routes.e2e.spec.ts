import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { jest } from '@jest/globals';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { databaseFor } from '@Bootstrap/Fastify/testDatabase';

/**
 * The accounts over HTTP, as a client speaks them: the application boots on a free port over a
 * database file of its own. A stop and a start on the same file is a restart, and the last case
 * checks that what was stored, and the tokens issued, survive it.
 */
describe('the accounts API', () => {
  let dir: string;
  let apps: FastifyApplication[] = [];

  const boot = async (): Promise<string> => {
    process.env.DATABASE_URL = await databaseFor(dir);
    const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
    const logger = { info() {}, warn() {}, debug() {}, error() {} };
    const app = await createApplication({ logger });
    await app.start(0);
    apps.push(app);
    return `${app.address}/${app.apiPrefix}`;
  };

  const call = async (api: string, method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json().catch(() => undefined) };
  };

  const ana = { email: 'Ana@Example.com', password: 'a long password', roles: ['traveller', 'host'] };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-api-'));
  });

  afterEach(async () => {
    for (const app of apps) await app.stop();
    apps = [];
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DATABASE_URL;
  });

  it('signs an account up with its roles and answers its id', async () => {
    const api = await boot();

    const signedUp = await call(api, 'POST', '/accounts', ana);

    expect(signedUp.status).toBe(201);
    expect(signedUp.body).toEqual({ id: expect.any(String) });
  });

  it('refuses an email already used, whatever its case, with a conflict', async () => {
    const api = await boot();
    await call(api, 'POST', '/accounts', ana);

    const again = await call(api, 'POST', '/accounts', { ...ana, email: 'ANA@example.com' });

    expect(again.status).toBe(409);
  });

  it('refuses what the domain does not allow with a name, and a body of the wrong shape with 400', async () => {
    const api = await boot();

    expect((await call(api, 'POST', '/accounts', { ...ana, email: 'not an email' })).status).toBe(422);
    expect((await call(api, 'POST', '/accounts', { ...ana, password: 'short' })).status).toBe(422);
    expect((await call(api, 'POST', '/accounts', { ...ana, roles: [] })).status).toBe(422);
    expect((await call(api, 'POST', '/accounts', { ...ana, roles: ['admin'] })).status).toBe(422);
    expect((await call(api, 'POST', '/accounts', { email: 'bo@example.com', roles: ['host'] })).status).toBe(400);
    expect((await call(api, 'POST', '/accounts', { ...ana, roles: 'host' })).status).toBe(400);
  });

  it('signs in with the right password and answers a token; a wrong password and an unknown email look the same', async () => {
    const api = await boot();
    await call(api, 'POST', '/accounts', ana);

    const signedIn = await call(api, 'POST', '/accounts/login', { email: ana.email, password: ana.password });
    const wrongPassword = await call(api, 'POST', '/accounts/login', { email: ana.email, password: 'not it at all' });
    const unknownEmail = await call(api, 'POST', '/accounts/login', {
      email: 'nobody@example.com',
      password: ana.password,
    });

    expect(signedIn.status).toBe(200);
    expect(signedIn.body).toEqual({ token: expect.any(String) });
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(unknownEmail.body).toEqual(wrongPassword.body);
  });

  it('reads the account of the signed-in person, and refuses a request that proves nothing', async () => {
    const api = await boot();
    const { body: signedUp } = await call(api, 'POST', '/accounts', ana);
    const { body: signedIn } = await call(api, 'POST', '/accounts/login', { email: ana.email, password: ana.password });

    expect((await call(api, 'GET', '/accounts/me')).status).toBe(401);
    expect((await call(api, 'GET', '/accounts/me', undefined, 'not-a-token')).status).toBe(401);

    const me = await call(api, 'GET', '/accounts/me', undefined, signedIn.token);
    expect(me.status).toBe(200);
    expect(me.body).toEqual({ id: signedUp.id, email: 'ana@example.com', roles: ['traveller', 'host'] });
  });

  it('keeps the accounts and the tokens of an application stopped and started again on the same file', async () => {
    const first = await boot();
    const { body: signedUp } = await call(first, 'POST', '/accounts', ana);
    const { body: signedIn } = await call(first, 'POST', '/accounts/login', {
      email: ana.email,
      password: ana.password,
    });
    await apps.pop()!.stop();

    // A fresh module graph (jest resets modules per test, and the database is opened again).
    jest.resetModules();
    const second = await boot();

    const me = await call(second, 'GET', '/accounts/me', undefined, signedIn.token);
    expect(me.body).toEqual({ id: signedUp.id, email: 'ana@example.com', roles: ['traveller', 'host'] });
    expect((await call(second, 'POST', '/accounts/login', { email: ana.email, password: ana.password })).status).toBe(
      200,
    );
    expect((await call(second, 'POST', '/accounts', ana)).status).toBe(409);
  });
});
