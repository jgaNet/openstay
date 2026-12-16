import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import {
  administratorSignUp,
  createEphemeralUrl,
  listUnverified,
  unlisted,
} from '@Bootstrap/Fastify/administrators.testing';

/**
 * Who is an administrator (ADR 155): an account whose address is listed in ADMIN_EMAILS, verified, open and not suspended. Nobody
 * takes a listed address by signing up or by changing their email, and an address that is listed but not verified makes no
 * administrator; the operations every account made are read by an administrator only, as Accounts says who is one.
 */
const ADMIN = 'listed-admin@example.com';
const UNVERIFIED = 'listed-unverified@example.com';
const RESERVED = 'listed-reserved@example.com';
let app: FastifyApplication;
let api: string;
let databaseUrl: string;
let administrators: ReturnType<typeof administratorSignUp>;
beforeAll(async () => {
  databaseUrl = await createEphemeralUrl();
  app = await createApplication({ databaseUrl, adminEmails: `${ADMIN}, ${UNVERIFIED}, ${RESERVED}` });
  administrators = administratorSignUp(databaseUrl, `${ADMIN}, ${UNVERIFIED}, ${RESERVED}`);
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

async function settled(operationId: string, token?: string): Promise<{ status: string; error?: string }> {
  for (let attempt = 0; attempt < 400; attempt++) {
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

async function signUp(email: string): Promise<{ status: string; error?: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  return settled(((await accepted.json()) as { operationId: string }).operationId);
}

async function signIn(email: string): Promise<{ token: string; id: string }> {
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

describe('Administrators are listed, verified accounts (ADR 155)', () => {
  it('refuses a sign-up under a listed address, by name, whatever its case', async () => {
    expect(await signUp(RESERVED)).toMatchObject({ status: 'ERROR', error: 'AdministratorEmailReserved' });
    expect(await signUp(RESERVED.toUpperCase())).toMatchObject({
      status: 'ERROR',
      error: 'AdministratorEmailReserved',
    });
  });

  it('refuses a change of email to a listed address, by name', async () => {
    expect((await signUp('wants-admin@example.com')).status).toBe('SUCCESS');
    const { token } = await signIn('wants-admin@example.com');

    const accepted = await request(
      'PUT',
      '/accounts/me/email',
      { email: RESERVED, password: 'a-long-password' },
      token,
    );
    const outcome =
      accepted.status === 202
        ? await settled(((await accepted.json()) as { operationId: string }).operationId, token)
        : { status: accepted.status === 200 ? 'SUCCESS' : 'ERROR', ...((await accepted.json()) as { error?: string }) };
    expect(outcome).toMatchObject({ status: 'ERROR', error: 'AdministratorEmailReserved' });
  });

  it('makes no administrator of an account whose listed address is not verified', async () => {
    expect((await signUp(unlisted(UNVERIFIED))).status).toBe('SUCCESS');
    await listUnverified(databaseUrl, unlisted(UNVERIFIED), UNVERIFIED);
    const unverified = await signIn(UNVERIFIED);

    expect((await request('GET', `/admin/accounts/${unverified.id}`, undefined, unverified.token)).status).toBe(403);
    expect((await request('GET', '/operations', undefined, unverified.token)).status).toBe(403);
  });

  it("lets a verified listed account read every account's operations, and nobody else", async () => {
    expect((await signUp(administrators.address(ADMIN))).status).toBe('SUCCESS');
    await administrators.listed(ADMIN);
    const admin = await signIn(ADMIN);
    expect((await signUp('someone@example.com')).status).toBe('SUCCESS');
    const someone = await signIn('someone@example.com');

    const accepted = await request('PUT', '/accounts/me/language', { language: 'en' }, someone.token);
    const { operationId } = (await accepted.json()) as { operationId: string };
    expect((await settled(operationId, someone.token)).status).toBe('SUCCESS');

    expect((await request('GET', `/operations/${operationId}`, undefined, admin.token)).status).toBe(200);
    expect((await request('GET', '/operations', undefined, admin.token)).status).toBe(200);
    expect((await request('GET', '/operations', undefined, someone.token)).status).toBe(403);
  });
});
