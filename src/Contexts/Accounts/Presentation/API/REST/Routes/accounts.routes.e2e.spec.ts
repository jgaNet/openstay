import { jest } from '@jest/globals';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

/**
 * Accounts over HTTP, as a client speaks it: sign-up is answered 202 and read at /v1/operations, and a
 * sign-in or a read of one's own account is answered at once. One database file per suite, so that the
 * restart case can start the application again on what the first run left.
 */
let app: FastifyApplication;
let api: string;
const databasePath = join(mkdtempSync(join(tmpdir(), 'openstay-accounts-')), 'openstay.sqlite');

async function boot(): Promise<FastifyApplication> {
  process.env.DATABASE_PATH = databasePath;
  const { createApplication } = await import('@Bootstrap/Fastify/createApplication');
  const started = await createApplication();
  await started.start(0);
  api = `${started.address}/${started.apiPrefix}`;
  return started;
}

beforeAll(async () => {
  app = await boot();
});
afterAll(() => app.stop());

async function post(path: string, body: unknown, token?: string) {
  return fetch(`${api}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

async function signUp(body: unknown): Promise<string> {
  const response = await post('/accounts', body);
  expect(response.status).toBe(202);
  return (await response.json()).operationId;
}

/** Reads an operation until it has an outcome: sign-up is answered before its handler has finished. */
async function outcome(operationId: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const response = await fetch(`${api}/operations/${operationId}`);
    const body = await response.json();
    if (body.status !== 'PENDING') return body;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('the operation never ended');
}

async function signIn(email: string, password: string) {
  return post('/accounts/login', { email, password });
}

describe('accounts', () => {
  it('signs someone up as a traveller and a host, and answers the new account id as the outcome', async () => {
    const operationId = await signUp({
      email: 'Ada@Example.org',
      password: 'correct horse',
      roles: ['traveller', 'host'],
    });

    const done = await outcome(operationId);
    expect(done.status).toBe('SUCCESS');
    expect(done.result).toEqual(expect.stringMatching(/^[0-9a-f-]{36}$/));
  });

  it('refuses a second account on an email already used, whatever its case', async () => {
    const done = await outcome(
      await signUp({ email: 'ada@example.ORG', password: 'another one', roles: ['traveller'] }),
    );

    expect(done.status).toBe('ERROR');
    expect(done.error.type).toBe('EmailAlreadyUsed');
  });

  it('refuses a password under eight characters, an email that is not one, no role and an unknown role', async () => {
    const weak = await outcome(await signUp({ email: 'bob@example.org', password: 'short', roles: ['host'] }));
    const notAnEmail = await outcome(
      await signUp({ email: 'bob-at-example', password: 'long enough', roles: ['host'] }),
    );
    const noRole = await outcome(await signUp({ email: 'carol@example.org', password: 'long enough', roles: [] }));
    const unknown = await outcome(
      await signUp({ email: 'dan@example.org', password: 'long enough', roles: ['admin'] }),
    );

    expect([weak.status, notAnEmail.status, noRole.status, unknown.status]).toEqual([
      'ERROR',
      'ERROR',
      'ERROR',
      'ERROR',
    ]);
    expect(weak.error.type).toBe('WeakPassword');
    expect(unknown.error.type).toBe('UnknownAccountRole');
  });

  it('answers 400 for a body of the wrong shape, before the domain sees it', async () => {
    expect((await post('/accounts', { email: 'eve@example.org', password: 12345678, roles: ['host'] })).status).toBe(
      400,
    );
    expect((await post('/accounts', { email: 'eve@example.org', password: 'long enough', roles: 'host' })).status).toBe(
      400,
    );
    expect((await post('/accounts', { email: 'eve@example.org', password: 'long enough' })).status).toBe(400);
  });

  it('refuses a wrong password and an unknown email with the same answer', async () => {
    const wrongPassword = await signIn('ada@example.org', 'not the password');
    const unknownEmail = await signIn('nobody@example.org', 'correct horse');

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(await wrongPassword.json()).toEqual(await unknownEmail.json());
  });

  it('signs in with the right password and answers a token that reads one’s own account', async () => {
    const response = await signIn('ADA@example.org', 'correct horse');
    expect(response.status).toBe(200);
    const { token } = await response.json();

    const me = await fetch(`${api}/accounts/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({
      id: expect.any(String),
      email: 'ada@example.org',
      roles: ['host', 'traveller'],
    });
  });

  it('refuses a read of one’s own account without a token, and any request with a token that proves nothing', async () => {
    expect((await fetch(`${api}/accounts/me`)).status).toBe(401);
    expect((await fetch(`${api}/accounts/me`, { headers: { authorization: 'Bearer nonsense' } })).status).toBe(401);
    expect((await fetch(`${api}/operations`, { headers: { authorization: 'Basic abc' } })).status).toBe(401);
  });

  it('keeps every account and every token across a restart of the application on the same file', async () => {
    const { token } = await (await signIn('ada@example.org', 'correct horse')).json();

    await app.stop();
    jest.resetModules();
    app = await boot();

    expect((await signIn('ada@example.org', 'correct horse')).status).toBe(200);
    const me = await fetch(`${api}/accounts/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(me.status).toBe(200);
    expect((await me.json()).email).toBe('ada@example.org');
  });
});
