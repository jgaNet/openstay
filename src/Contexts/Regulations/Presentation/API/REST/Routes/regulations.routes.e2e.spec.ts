import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * The city registration rules over HTTP (feature 79, ADR 81): an administrator sets a city's rule and it is read by anyone; anyone else
 * is refused with 403, a request signed in by nobody with 401, and a pattern that is not a regular expression with 422, named by its rule.
 * Each setting is one audit entry, kept about the city in lower case.
 */
const ADMIN = 'regulations-admin-1@example.com';
const VISITOR = 'regulations-visitor-1@example.com';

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

describe('PUT /admin/cities/{city}/registration', () => {
  it('sets the rule of a city for an administrator, and answers it', async () => {
    const admin = await account(ADMIN);

    const res = await request(
      'PUT',
      '/admin/cities/Lisbon/registration',
      { required: true, pattern: '[A-Z]{2}\\d{4}' },
      admin,
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ required: true, pattern: '[A-Z]{2}\\d{4}' });
  });

  it('answers 403, named NotAllowed, to an account that is not an administrator', async () => {
    const visitor = await account(VISITOR);

    const res = await request('PUT', '/admin/cities/porto/registration', { required: false, pattern: null }, visitor);

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: 'NotAllowed' });
  });

  it('answers 401 to a request signed in by nobody', async () => {
    const res = await request('PUT', '/admin/cities/porto/registration', { required: false, pattern: null });

    expect(res.status).toBe(401);
  });

  it('answers 422, named by the rule, to a pattern that is not a regular expression', async () => {
    const admin = await account(ADMIN);

    const res = await request('PUT', '/admin/cities/porto/registration', { required: true, pattern: '[A-Z' }, admin);

    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: 'InvalidRegistrationPattern' });
  });

  it('answers 422, named by the rule, to a rule that requires a number and names no pattern', async () => {
    const admin = await account(ADMIN);

    const res = await request('PUT', '/admin/cities/porto/registration', { required: true, pattern: null }, admin);

    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: 'RegistrationPatternRequired' });
  });

  it("answers 400 when the body is missing a field: its shape is the transport's to refuse", async () => {
    const admin = await account(ADMIN);

    const res = await request('PUT', '/admin/cities/porto/registration', { required: true }, admin);

    expect(res.status).toBe(400);
  });

  it('lifts the rule with required false and no pattern, and the city reads it so', async () => {
    const admin = await account(ADMIN);

    const lifted = await request('PUT', '/admin/cities/faro/registration', { required: false, pattern: null }, admin);
    expect(lifted.status).toBe(200);

    const read = await request('GET', '/cities/faro/registration');
    expect(await read.json()).toEqual({ required: false, pattern: null });
  });
});

describe('GET /cities/{city}/registration', () => {
  it('reads the rule of a city, signed in or not, whatever the case of the name', async () => {
    const res = await request('GET', '/cities/LISBON/registration');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ required: true, pattern: '[A-Z]{2}\\d{4}' });
  });

  it('reads { required: false, pattern: null } for a city with no rule', async () => {
    const res = await request('GET', '/cities/nowhere-at-all/registration');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ required: false, pattern: null });
  });

  it('replaces the rule a city had when an administrator sets it again', async () => {
    const admin = await account(ADMIN);
    await request('PUT', '/admin/cities/lisbon/registration', { required: true, pattern: '\\d{6}' }, admin);

    const read = await request('GET', '/cities/Lisbon/registration');

    expect(await read.json()).toEqual({ required: true, pattern: '\\d{6}' });
  });
});

describe('the audit log of a city rule', () => {
  it('keeps one entry per setting, about the city in lower case, with no note', async () => {
    const admin = await account(ADMIN);
    await request('PUT', '/admin/cities/Madrid/registration', { required: false, pattern: null }, admin);

    let entries: { action: string; subjectId: string; note: string | null }[] = [];
    for (let attempt = 0; attempt < 200 && entries.length === 0; attempt++) {
      entries = (await (
        await request('GET', '/admin/audit?subjectId=madrid', undefined, admin)
      ).json()) as typeof entries;
      if (entries.length === 0) await new Promise(resolve => setTimeout(resolve, 10));
    }

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ action: 'city-registration-set', subjectId: 'madrid', note: null });
  });
});
