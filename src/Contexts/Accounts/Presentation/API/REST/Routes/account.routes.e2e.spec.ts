import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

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

/** Follows an operation to its outcome, as a client does. */
async function outcome(operationId: string): Promise<{ status: string; result?: unknown; error?: { type: string } }> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const record = await (await fetch(`${api}/operations/${operationId}`)).json();
    if (record.status !== 'PENDING') return record;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error(`Operation ${operationId} never ended`);
}

async function signUp(body: unknown) {
  const response = await post('/accounts', body);
  expect(response.status).toBe(202);
  return outcome((await response.json()).operationId);
}

describe('accounts', () => {
  const ada = { email: 'Ada@Example.com', password: 'correct horse', roles: ['traveller', 'host'] };

  it('signs up, signs in and reads its own account', async () => {
    const created = await signUp(ada);
    expect(created.status).toBe('SUCCESS');
    expect(created.result).toEqual(expect.any(String));

    const login = await post('/accounts/login', { email: 'ada@example.com', password: ada.password });
    expect(login.status).toBe(200);
    const { token } = await login.json();

    const me = await fetch(`${api}/accounts/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ id: created.result, email: 'ada@example.com', roles: ['traveller', 'host'] });
  });

  it.each([
    [{ ...ada, email: 'ADA@example.COM' }, 'EmailAlreadyUsed'],
    [{ ...ada, email: 'bob@example.com', password: 'short' }, 'PasswordTooShort'],
    [{ ...ada, email: 'bob' }, 'InvalidEmailFormat'],
    [{ ...ada, email: 'bob@example.com', roles: [] }, 'NoRole'],
    [{ ...ada, email: 'bob@example.com', roles: ['admin'] }, 'UnknownRole'],
  ])('refuses %j as %s', async (body, type) => {
    const refused = await signUp(body);
    expect(refused.status).toBe('ERROR');
    expect(refused.error?.type).toBe(type);
  });

  it.each([
    { email: 'bob@example.com', password: 'correct horse' },
    { ...ada, roles: 'host' },
    { ...ada, password: 12345678 },
  ])('answers 400 to a body of the wrong shape: %j', async body => {
    expect((await post('/accounts', body)).status).toBe(400);
  });

  it('answers a wrong password and an unknown email the same 401', async () => {
    const wrong = await post('/accounts/login', { email: ada.email, password: 'wrong password' });
    const unknown = await post('/accounts/login', { email: 'nobody@example.com', password: 'wrong password' });

    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
  });

  it('refuses to read an account without a token, or with one that proves nothing', async () => {
    expect((await fetch(`${api}/accounts/me`)).status).toBe(401);
    expect((await fetch(`${api}/accounts/me`, { headers: { authorization: 'Bearer forged.token.x' } })).status).toBe(
      401,
    );
  });
});
