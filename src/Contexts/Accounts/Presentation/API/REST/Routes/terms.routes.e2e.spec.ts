import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * The versions of the terms (request 98). An administrator publishes a version, once: a version never changes. Anyone reads the
 * current one and any one by its name, 404 while none exists. A signed-in account accepts only the current version, and shows the one
 * it accepted last. Each version published is one entry of the audit log.
 */

const ADMIN = 'terms-admin@example.com';
const TRAVELLER = 'terms-traveller@example.com';

let app: FastifyApplication;
let api: string;
let administrator: string;
let traveller: string;

beforeAll(async () => {
  app = await createApplication({ databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()), adminEmails: ADMIN });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  administrator = await signUpAndSignIn(ADMIN);
  traveller = await signUpAndSignIn(TRAVELLER);
});

afterAll(async () => {
  await app.stop();
});

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; error?: string; result?: unknown };

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await sleep(5);
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function signUpAndSignIn(email: string): Promise<string> {
  const made = await settled(
    (
      (await (
        await request('POST', '/accounts', {
          email: administrators.address(email),
          password: 'a-long-password',
          roles: ['traveller'],
        })
      ).json()) as {
        operationId: string;
      }
    ).operationId,
  );
  expect(made.status).toBe('SUCCESS');
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

describe('The versions of the terms (request 98)', () => {
  it('answers 404 for the current version while none is published', async () => {
    expect((await request('GET', '/terms')).status).toBe(404);
  });

  it('answers 403 to anyone who is not an administrator, and publishes nothing', async () => {
    const refused = await request('POST', '/admin/terms', { version: '2026.1', text: 'The terms.' }, traveller);
    expect(refused.status).toBe(403);
    expect((await request('GET', '/terms/2026.1')).status).toBe(404);
  });

  it('publishes a version, which anyone reads as the current one and by its name', async () => {
    const published = await command(
      'POST',
      '/admin/terms',
      { version: '2026.1', text: 'The terms of 2026.' },
      administrator,
    );
    expect(published.status).toBe('SUCCESS');

    const current = (await (await request('GET', '/terms')).json()) as {
      version: string;
      text: string;
      publishedAt: string;
    };
    expect(current).toMatchObject({ version: '2026.1', text: 'The terms of 2026.' });
    expect(typeof current.publishedAt).toBe('string');

    const byName = await request('GET', '/terms/2026.1');
    expect(byName.status).toBe(200);
    expect(((await byName.json()) as { version: string }).version).toBe('2026.1');
    expect((await request('GET', '/terms/2026.9')).status).toBe(404);
  });

  it('refuses a version already published, and a malformed one, and changes nothing', async () => {
    const again = await command('POST', '/admin/terms', { version: '2026.1', text: 'Changed.' }, administrator);
    expect(again.status).toBe('ERROR');
    expect(again.error).toBe('TermsVersionExists');

    const malformed = await command('POST', '/admin/terms', { version: 'bad version!', text: 'Text.' }, administrator);
    expect(malformed.status).toBe('ERROR');

    const current = (await (await request('GET', '/terms')).json()) as { version: string; text: string };
    expect(current).toMatchObject({ version: '2026.1', text: 'The terms of 2026.' });
  });

  it('shows no accepted version until the account accepts one, and refuses a version that is not current', async () => {
    const before = (await (await request('GET', '/accounts/me', undefined, traveller)).json()) as {
      termsAccepted: unknown;
    };
    expect(before.termsAccepted).toBeNull();

    const notCurrent = await command('POST', '/accounts/me/terms/accept', { version: '2025.9' }, traveller);
    expect(notCurrent.status).toBe('ERROR');
    expect(notCurrent.error).toBe('NotTheCurrentTerms');

    const accepted = await command('POST', '/accounts/me/terms/accept', { version: '2026.1' }, traveller);
    expect(accepted.status).toBe('SUCCESS');

    const after = (await (await request('GET', '/accounts/me', undefined, traveller)).json()) as {
      termsAccepted: string;
    };
    expect(after.termsAccepted).toBe('2026.1');
  });

  it('keeps one audit entry per version published, which the administrator reads by the version', async () => {
    const published = await command(
      'POST',
      '/admin/terms',
      { version: '2026.2', text: 'The terms of 2026, again.' },
      administrator,
    );
    expect(published.status).toBe('SUCCESS');

    const audit = await request('GET', '/admin/audit?subjectId=2026.2', undefined, administrator);
    expect(audit.status).toBe(200);
    const entries = (await audit.json()) as { action: string; subjectId: string; adminId: string; note: unknown }[];
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ action: 'terms-published', subjectId: '2026.2', note: null });
  });
});

describe('Accounts → Backoffice', () => {
  it('publishes a version and keeps the id the request answered: the audit entry is found by that same id', async () => {
    const published = await command(
      'POST',
      '/admin/terms',
      { version: 'relation-1', text: 'Relation.' },
      administrator,
    );
    expect(published.status).toBe('SUCCESS');
    const id = (published.result as { id: string }).id;
    expect(id).toBe('relation-1');

    const audit = await request('GET', `/admin/audit?subjectId=${encodeURIComponent(id)}`, undefined, administrator);
    const entries = (await audit.json()) as { action: string; subjectId: string }[];
    expect(entries).toEqual([expect.objectContaining({ action: 'terms-published', subjectId: id })]);
  });
});
