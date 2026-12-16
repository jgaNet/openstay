import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Closing an account over HTTP (request 50): answered at once, since the closed account's token is refused from then on
 * (ADR 155). A closed account can no longer sign in, its token no longer reads anything, and its email is free for a new account.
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

/** An operation is followed by the account that made it: a closing's is read with its token. */
async function settled(operationId: string, token?: string): Promise<{ status: string; error?: string }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
    const record = (await (await fetch(`${api}/operations/${operationId}`, { headers })).json()) as {
      status: string;
      error?: string;
    };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function signUpAndSignIn(email: string): Promise<string> {
  const accepted = await post('/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  const { operationId } = (await accepted.json()) as { operationId: string };
  expect((await settled(operationId)).status).toBe('SUCCESS');

  const login = await post('/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

describe('POST /v1/accounts/me/close', () => {
  it('refuses a closing without a signed-in account', async () => {
    const response = await post('/accounts/me/close', {});

    expect(response.status).toBe(401);
  });

  it('closes the caller: the account cannot sign in, and its email is free for a new account', async () => {
    const token = await signUpAndSignIn('leaving@example.com');

    const closed = await post('/accounts/me/close', {}, token);
    expect(closed.status).toBe(200);

    // The token it held is refused at once: a closed account has no session left (ADR 155).
    const me = await fetch(`${api}/accounts/me`, { headers: { authorization: `Bearer ${token}` } });
    expect(me.status).toBe(401);

    const refused = await post('/accounts/login', { email: 'leaving@example.com', password: 'a-long-password' });
    expect(refused.status).toBe(401);

    const again = await post('/accounts', {
      email: 'leaving@example.com',
      password: 'another-long-password',
      roles: ['host'],
    });
    const { operationId: newId } = (await again.json()) as { operationId: string };
    expect((await settled(newId)).status).toBe('SUCCESS');
  });
});
