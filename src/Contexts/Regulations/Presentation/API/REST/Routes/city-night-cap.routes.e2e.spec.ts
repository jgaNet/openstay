import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * A city's night cap over HTTP (feature 93, ADR 92): an administrator sets a city's cap, or lifts it with null, and reads it; anyone else is
 * refused with 403, a request signed in by nobody with 401, and a cap that is not a whole number from 1 to 365 with 422. A city is named as
 * search names it, whatever its case, and each setting is one audit entry about the city in lower case.
 */
const ADMIN = 'night-cap-admin-1@example.com';
const VISITOR = 'night-cap-visitor-1@example.com';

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

describe('PUT /admin/cities/{city}/night-cap', () => {
  it('sets a city cap for an administrator, whatever the case of the city, and reads it back', async () => {
    const admin = await account(ADMIN);

    const set = await request('PUT', '/admin/cities/Bruges/night-cap', { nights: 10 }, admin);
    expect(set.status).toBe(200);
    expect(await set.json()).toEqual({ nights: 10 });

    const read = await request('GET', '/admin/cities/BRUGES/night-cap', undefined, admin);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ nights: 10 });
  });

  it('replaces the cap, and lifts it with null', async () => {
    const admin = await account(ADMIN);

    await request('PUT', '/admin/cities/Ghent/night-cap', { nights: 30 }, admin);
    await request('PUT', '/admin/cities/ghent/night-cap', { nights: 60 }, admin);
    expect(await (await request('GET', '/admin/cities/Ghent/night-cap', undefined, admin)).json()).toEqual({
      nights: 60,
    });

    const lifted = await request('PUT', '/admin/cities/Ghent/night-cap', { nights: null }, admin);
    expect(lifted.status).toBe(200);
    expect(await (await request('GET', '/admin/cities/Ghent/night-cap', undefined, admin)).json()).toEqual({
      nights: null,
    });
  });

  it('answers null for a city with no cap', async () => {
    const admin = await account(ADMIN);

    const read = await request('GET', '/admin/cities/Nowhere-Town/night-cap', undefined, admin);

    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ nights: null });
  });

  it('refuses a cap that is not a whole number from 1 to 365 with 422, and keeps the one it had', async () => {
    const admin = await account(ADMIN);
    await request('PUT', '/admin/cities/Leuven/night-cap', { nights: 20 }, admin);

    for (const nights of [0, 366, 2.5]) {
      const res = await request('PUT', '/admin/cities/Leuven/night-cap', { nights }, admin);
      expect(res.status).toBe(422);
      expect(await res.json()).toMatchObject({ error: 'InvalidNightCap' });
    }
    expect(await (await request('GET', '/admin/cities/Leuven/night-cap', undefined, admin)).json()).toEqual({
      nights: 20,
    });
  });

  it('refuses anyone who is not an administrator with 403, and a request by nobody with 401', async () => {
    const visitor = await account(VISITOR);

    const set = await request('PUT', '/admin/cities/Brugge/night-cap', { nights: 10 }, visitor);
    expect(set.status).toBe(403);
    const read = await request('GET', '/admin/cities/Brugge/night-cap', undefined, visitor);
    expect(read.status).toBe(403);

    const anonymous = await request('GET', '/admin/cities/Brugge/night-cap');
    expect(anonymous.status).toBe(401);
  });

  it('writes one audit entry for each setting, about the city in lower case', async () => {
    const admin = await account(ADMIN);
    await request('PUT', '/admin/cities/Antwerp/night-cap', { nights: 90 }, admin);

    let entries: { action: string; subjectId: string; note: string | null }[] = [];
    for (let attempt = 0; attempt < 200 && entries.length === 0; attempt++) {
      entries = (await (
        await request('GET', '/admin/audit?subjectId=antwerp', undefined, admin)
      ).json()) as typeof entries;
      if (entries.length === 0) await new Promise(resolve => setTimeout(resolve, 10));
    }

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ action: 'city-night-cap-set', subjectId: 'antwerp', note: null });
  });
});
