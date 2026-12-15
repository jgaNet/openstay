import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * The audit log over HTTP (ADR 70): an administrator reads the entries about one subject, the oldest first; anyone else is refused
 * with 403, and a request without a subject with 400. A subject with no entry reads `[]`.
 */
const ADMIN = 'audit-admin-1@example.com';
const VISITOR = 'audit-visitor-1@example.com';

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
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

async function account(email: string): Promise<string> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles: ['traveller'],
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

type Settled = { status: string };

async function settled(operationId: string): Promise<Settled> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (await fetch(`${api}/operations/${operationId}`)).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

describe('GET /admin/audit', () => {
  it('answers 400 without a subject', async () => {
    const admin = await account(ADMIN);

    expect((await request('GET', '/admin/audit', undefined, admin)).status).toBe(400);
  });

  it('answers 403 to an account that is not an administrator', async () => {
    const visitor = await account(VISITOR);

    const res = await request('GET', '/admin/audit?subjectId=anything', undefined, visitor);

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ message: 'Only an administrator reads the audit log' });
  });

  it('answers [] for a subject with no entry, to an administrator', async () => {
    const admin = await account(ADMIN);

    const res = await request('GET', '/admin/audit?subjectId=no-decision-here', undefined, admin);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it('has no route that changes an entry', async () => {
    const admin = await account(ADMIN);

    expect((await request('POST', '/admin/audit?subjectId=x', {}, admin)).status).toBe(404);
    expect((await request('DELETE', '/admin/audit?subjectId=x', undefined, admin)).status).toBe(404);
  });
});
