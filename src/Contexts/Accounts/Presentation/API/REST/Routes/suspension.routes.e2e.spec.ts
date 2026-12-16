import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * Suspending an account over HTTP (request 66): an administrator suspends and reinstates, anyone else is 403 at once. A suspended
 * account signs in no more, and every token it held is refused; a reinstated one signs in with a new token, and the old ones stay refused.
 */
const ADMIN = 'suspension-admin@example.com';
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({ databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()), adminEmails: ADMIN });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** An operation is followed by the account that made it: a command's is read with the caller's token. */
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

async function signUpAndSignIn(email: string): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles: ['traveller'],
  });
  const { operationId } = (await accepted.json()) as { operationId: string };
  expect((await settled(operationId)).status).toBe('SUCCESS');

  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

let administrator: { token: string; id: string };
beforeAll(async () => {
  administrator = await signUpAndSignIn(ADMIN);
});

describe('POST /v1/admin/accounts/{id}/suspend and reinstate', () => {
  it('refuses anyone who is not an administrator at once, and reads an account only to an administrator', async () => {
    const traveller = await signUpAndSignIn('suspension-traveller@example.com');
    const victim = await signUpAndSignIn('suspension-victim@example.com');

    const suspend = await request(
      'POST',
      `/admin/accounts/${victim.id}/suspend`,
      { reason: 'cheats' },
      traveller.token,
    );
    expect(suspend.status).toBe(403);
    expect((await request('GET', `/admin/accounts/${victim.id}`, undefined, traveller.token)).status).toBe(403);
    expect((await request('POST', `/admin/accounts/${victim.id}/suspend`, { reason: 'cheats' })).status).toBe(401);
  });

  it('suspends an account: it signs in no more, and its tokens are refused on every request', async () => {
    const admin = administrator;
    const victim = await signUpAndSignIn('suspension-cheat@example.com');

    const accepted = await request(
      'POST',
      `/admin/accounts/${victim.id}/suspend`,
      { reason: 'cheats travellers' },
      admin.token,
    );
    expect(accepted.status).toBe(202);
    const { operationId } = (await accepted.json()) as { operationId: string };
    expect((await settled(operationId, admin.token)).status).toBe('SUCCESS');

    expect(
      (await request('POST', '/accounts/login', { email: 'suspension-cheat@example.com', password: 'a-long-password' }))
        .status,
    ).toBe(401);
    expect((await request('GET', '/accounts/me', undefined, victim.token)).status).toBe(401);

    const read = (await (await request('GET', `/admin/accounts/${victim.id}`, undefined, admin.token)).json()) as {
      status: string;
      email: string;
    };
    expect(read).toMatchObject({ id: victim.id, status: 'suspended', email: 'suspension-cheat@example.com' });
  });

  it('reinstates a suspended account: it signs in with a new token, and the tokens it had before stay refused', async () => {
    const admin = administrator;
    const victim = await signUpAndSignIn('suspension-appeal@example.com');
    const { operationId: suspended } = (await (
      await request('POST', `/admin/accounts/${victim.id}/suspend`, { reason: 'reviewed' }, admin.token)
    ).json()) as { operationId: string };
    expect((await settled(suspended, admin.token)).status).toBe('SUCCESS');

    const { operationId: reinstated } = (await (
      await request('POST', `/admin/accounts/${victim.id}/reinstate`, { note: 'appealed' }, admin.token)
    ).json()) as { operationId: string };
    expect((await settled(reinstated, admin.token)).status).toBe('SUCCESS');

    const login = await request('POST', '/accounts/login', {
      email: 'suspension-appeal@example.com',
      password: 'a-long-password',
    });
    expect(login.status).toBe(200);
    const { token } = (await login.json()) as { token: string };
    expect(token).not.toBe(victim.token);
    expect((await request('GET', '/accounts/me', undefined, token)).status).toBe(200);
    expect((await request('GET', '/accounts/me', undefined, victim.token)).status).toBe(401);
  });

  it('refuses an administrator suspending their own account, as an operation that ends in ERROR', async () => {
    const admin = administrator;

    const { operationId } = (await (
      await request('POST', `/admin/accounts/${admin.id}/suspend`, { reason: 'myself' }, admin.token)
    ).json()) as { operationId: string };
    expect(await settled(operationId, admin.token)).toMatchObject({
      status: 'ERROR',
      error: 'CannotSuspendOwnAccount',
    });
  });
});
