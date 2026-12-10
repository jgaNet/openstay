import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The accounts API over HTTP, as a client sees it. Sign-up is accepted at once and its outcome is
 * followed at /v1/operations/:id; the other two answer at once.
 */
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const post = (path: string, body: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

/** Signs up and follows the operation to its outcome, as a client does. */
async function signUp(body: unknown) {
  const accepted = await post('/accounts', body);
  expect(accepted.status).toBe(202);
  const { operationId } = (await accepted.json()) as { operationId: string };

  const operation = await settled(operationId);
  return { operationId, ...operation };
}

async function settled(operationId: string): Promise<{ status: string; result?: unknown; error?: unknown }> {
  return settledAt(api, operationId);
}

async function settledAt(
  base: string,
  operationId: string,
): Promise<{ status: string; result?: unknown; error?: unknown }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const response = await fetch(`${base}/operations/${operationId}`);
    const record = (await response.json()) as { status: string; result?: unknown; error?: unknown };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

describe('POST /v1/accounts', () => {
  it('accepts a sign-up at once and makes the account, whose id is the operation result', async () => {
    const outcome = await signUp({ email: 'Alice@Example.com', password: 'a-long-password', roles: ['traveller'] });

    expect(outcome).toMatchObject({ status: 'SUCCESS', result: expect.any(String) });
  });

  it('refuses an email already used, whatever its case, as the operation error', async () => {
    const outcome = await signUp({ email: 'alice@example.COM', password: 'another-password', roles: ['host'] });

    expect(outcome.status).toBe('ERROR');
  });

  it('refuses a short password, a bad email and an empty set of roles as the operation error', async () => {
    for (const body of [
      { email: 'bob@example.com', password: 'short', roles: ['host'] },
      { email: 'not-an-email', password: 'a-long-password', roles: ['host'] },
      { email: 'carol@example.com', password: 'a-long-password', roles: [] },
      { email: 'dan@example.com', password: 'a-long-password', roles: ['admin'] },
    ]) {
      expect((await signUp(body)).status).toBe('ERROR');
    }
  });

  it('answers 400 for a body missing a field or with a field of the wrong type', async () => {
    expect((await post('/accounts', { email: 'eve@example.com', roles: ['host'] })).status).toBe(400);
    expect((await post('/accounts', { email: 'eve@example.com', password: 12345678, roles: ['host'] })).status).toBe(
      400,
    );
    expect(
      (await post('/accounts', { email: 'eve@example.com', password: 'a-long-password', roles: 'host' })).status,
    ).toBe(400);
  });
});

describe('POST /v1/accounts/login and GET /v1/accounts/me', () => {
  it('signs in with the email and password, and the token reads the account back', async () => {
    const login = await post('/accounts/login', { email: 'ALICE@example.com', password: 'a-long-password' });
    expect(login.status).toBe(200);
    const { token } = (await login.json()) as { token: string };

    const me = await fetch(`${api}/accounts/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({
      id: expect.any(String),
      email: 'alice@example.com',
      roles: ['traveller'],
      emailVerified: false,
      twoFactor: false,
      language: 'en',
      termsAccepted: null,
    });
  });

  it('refuses a wrong password and an unknown email with the same answer', async () => {
    const wrong = await post('/accounts/login', { email: 'alice@example.com', password: 'not-the-password' });
    const unknown = await post('/accounts/login', { email: 'nobody@example.com', password: 'a-long-password' });

    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
  });

  it('answers 401 to a caller with no token, or one that proves nothing', async () => {
    expect((await fetch(`${api}/accounts/me`)).status).toBe(401);
    expect((await fetch(`${api}/accounts/me`, { headers: { authorization: 'Bearer forged.token' } })).status).toBe(401);
  });
});

describe('GET /v1/accounts/me/export', () => {
  const login = async (email: string) => {
    const response = await post('/accounts/login', { email, password: 'a-long-password' });
    return ((await response.json()) as { token: string }).token;
  };
  const exportOf = (token?: string) =>
    fetch(`${api}/accounts/me/export`, { headers: token ? { authorization: `Bearer ${token}` } : {} });

  it('answers the caller their account without a password, and an empty list of everything else they hold none of', async () => {
    await signUp({ email: 'exporter@example.com', password: 'a-long-password', roles: ['traveller'] });
    const response = await exportOf(await login('exporter@example.com'));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      account: { id: expect.any(String), email: 'exporter@example.com', roles: ['traveller'] },
      bookings: [],
      quotes: [],
      holds: [],
      favourites: [],
      receipts: [],
      passport: null,
    });
  });

  it('answers 401 to a caller who is not signed in', async () => {
    expect((await exportOf()).status).toBe(401);
  });
});
