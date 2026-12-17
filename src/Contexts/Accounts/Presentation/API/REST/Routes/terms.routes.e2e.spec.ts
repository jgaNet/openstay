import { createServer, Server } from 'http';
import { AddressInfo } from 'net';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * The versions of the terms (request 98). An administrator publishes a version, once: a version never changes. The first takes effect
 * at once; any later one is announced at least fifteen days before it takes effect, and every open account is told (terms, article
 * 4.2). Anyone reads the version in force with the next one announced, and any one by its name, 404 while none exists. A signed-in
 * account accepts the version in force, or the next one in advance, and shows the one it accepted last. Each version published is one
 * entry of the audit log. The day a version takes effect is reached in terms-gates.e2e.spec.ts, where the server is restarted on the
 * same database with a later `CLOCK_OFFSET_DAYS`.
 */

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const ADMIN = 'terms-admin@example.com';
const TRAVELLER = 'terms-traveller@example.com';
const DAY_MS = 86_400_000;

let notifyUrl: string;
let service: Server;
let app: FastifyApplication;
let api: string;
let administrator: string;
let traveller: string;

beforeAll(async () => {
  // The outside notice service, as a stand-in on this machine that accepts every notice: without one, no notice is owed.
  service = createServer((request, response) => {
    request.resume();
    request.on('end', () => response.writeHead(202).end());
  });
  await new Promise<void>(resolve => service.listen(0, '127.0.0.1', resolve));
  notifyUrl = `http://127.0.0.1:${(service.address() as AddressInfo).port}/notify`;
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: ADMIN,
    notifyUrl,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, ADMIN);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  administrator = await signUpAndSignIn(ADMIN);
  traveller = await signUpAndSignIn(TRAVELLER);
});

afterAll(async () => {
  await app.stop();
  await new Promise(resolve => service.close(resolve));
});

type CurrentTerms = {
  version: string;
  text: string;
  publishedAt: string;
  effectiveAt: string;
  upcoming: { version: string; effectiveAt: string; publishedAt: string } | null;
};

const current = async () => (await (await request('GET', '/terms')).json()) as CurrentTerms;

type Notification = { kind: string; title: string; body: string; url: string };

/** The account's notifications, once one of `kind` is there or after a while; at once without a kind. */
async function notifications(token: string, kind?: string): Promise<Notification[]> {
  let listed: Notification[] = [];
  for (let attempt = 0; attempt < (kind ? 200 : 1); attempt++) {
    const answer = (await (await request('GET', '/accounts/me/notifications', undefined, token)).json()) as {
      notifications: Notification[];
    };
    listed = answer.notifications;
    if (listed.some(each => each.kind === kind)) return listed;
    await sleep(10);
  }
  return listed;
}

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

  it('publishes the first version, in force at once, which anyone reads as the one in force and by its name', async () => {
    const published = await command(
      'POST',
      '/admin/terms',
      { version: '2026.1', text: 'The terms of 2026.' },
      administrator,
    );
    expect(published.status).toBe('SUCCESS');

    const inForce = await current();
    expect(inForce).toMatchObject({ version: '2026.1', text: 'The terms of 2026.', upcoming: null });
    expect(typeof inForce.publishedAt).toBe('string');
    expect(inForce.effectiveAt).toBe(inForce.publishedAt);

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

    const badDate = await command(
      'POST',
      '/admin/terms',
      { version: '2026.9', text: 'Text.', effectiveAt: 'soon' },
      administrator,
    );
    expect(badDate.error).toBe('MalformedEffectiveAt');

    // The shape only at the transport: a date that is not a string answers 400, and publishes nothing.
    const notAString = await request(
      'POST',
      '/admin/terms',
      { version: '2026.9', text: 'Text.', effectiveAt: 12 },
      administrator,
    );
    expect(notAString.status).toBe(400);

    expect(await current()).toMatchObject({ version: '2026.1', text: 'The terms of 2026.', upcoming: null });
    expect((await request('GET', '/terms/2026.9')).status).toBe(404);
  });

  it('tells no account of the first version: it took effect at once', async () => {
    const listed = await notifications(traveller);
    expect(listed.some(each => each.kind === 'terms-announced')).toBe(false);
  });

  it('shows no accepted version until the account accepts one, and refuses a version that is not in force', async () => {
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

  it('refuses a later version taking effect less than fifteen days after its publication, and publishes nothing', async () => {
    const tooSoon = await command(
      'POST',
      '/admin/terms',
      {
        version: '2026.2',
        text: 'The terms of 2026, again.',
        effectiveAt: new Date(Date.now() + 10 * DAY_MS).toISOString(),
      },
      administrator,
    );
    expect(tooSoon.status).toBe('ERROR');
    expect(tooSoon.error).toBe('TermsNoticeTooShort');
    expect((await request('GET', '/terms/2026.2')).status).toBe(404);
  });

  it('announces a later version fifteen days ahead when no date is given: the one in force stays, the next one is upcoming', async () => {
    const before = Date.now();
    const published = await command(
      'POST',
      '/admin/terms',
      { version: '2026.2', text: 'The terms of 2026, again.' },
      administrator,
    );
    expect(published.status).toBe('SUCCESS');

    const terms = await current();
    expect(terms).toMatchObject({ version: '2026.1', text: 'The terms of 2026.' });
    expect(terms.upcoming).toMatchObject({ version: '2026.2' });
    const notice = new Date(terms.upcoming!.effectiveAt).getTime() - new Date(terms.upcoming!.publishedAt).getTime();
    expect(notice).toBe(15 * DAY_MS);
    expect(new Date(terms.upcoming!.publishedAt).getTime()).toBeGreaterThanOrEqual(before - 1000);

    const byName = (await (await request('GET', '/terms/2026.2')).json()) as { text: string; effectiveAt: string };
    expect(byName).toMatchObject({ text: 'The terms of 2026, again.', effectiveAt: terms.upcoming!.effectiveAt });
  });

  it('tells every open account of the version announced, in the app, with the page of the terms', async () => {
    const listed = await notifications(traveller, 'terms-announced');
    const told = listed.filter(each => each.kind === 'terms-announced');
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ title: 'New terms of use', url: '/en/terms/' });
    expect(told[0].body).toContain('Version 2026.2 of the terms of use takes effect on');
  });

  it('accepts a version that takes effect at a later date given, the thirty days of an important change', async () => {
    const published = await command(
      'POST',
      '/admin/terms',
      { version: '2026.3', text: 'The terms of 2027.', effectiveAt: new Date(Date.now() + 30 * DAY_MS).toISOString() },
      administrator,
    );
    expect(published.status).toBe('SUCCESS');
    // The next one to take effect stays the upcoming one.
    expect((await current()).upcoming).toMatchObject({ version: '2026.2' });
  });

  it('lets an account accept the upcoming version in advance, and no version after it', async () => {
    const later = await command('POST', '/accounts/me/terms/accept', { version: '2026.3' }, traveller);
    expect(later.error).toBe('NotTheCurrentTerms');

    const inAdvance = await command('POST', '/accounts/me/terms/accept', { version: '2026.2' }, traveller);
    expect(inAdvance.status).toBe('SUCCESS');
    const me = (await (await request('GET', '/accounts/me', undefined, traveller)).json()) as { termsAccepted: string };
    expect(me.termsAccepted).toBe('2026.2');
  });

  it('keeps one audit entry per version published, which the administrator reads by the version', async () => {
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
