import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * Messaging tells Moderation a message was reported: the report is opened on the id Messaging answered, open, with the message,
 * the reporter, the reason and when. Only an administrator, named by ADMIN_EMAILS, reads it.
 */
const ADMIN = 'moderator@example.com';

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

type Settled = { status: string; result?: { id: string }; error?: { type: string } };

async function settled(operationId: string, token?: string): Promise<Settled> {
  // Read for ten seconds at most, not a number of times: under a whole run, with transactions side by side (ADR 217), a sign-up
  // can take longer than two hundred quick reads.
  for (const until = Date.now() + 10_000; Date.now() < until;) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

type Person = { token: string; id: string };

async function account(email: string, roles: string[]): Promise<Person> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

async function listing(token: string): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Lisbon',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      token,
    )
  ).result!.id;
  await command('POST', `/listings/${id}/publish`, undefined, token);
  return id;
}

describe('Messaging → Moderation', () => {
  it('opens the report on the id the reporter was answered, for the administrators', async () => {
    const host = await account('mod-host-1@example.com', ['host']);
    const traveller = await account('mod-traveller-1@example.com', ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const conversation = (
      await command(
        'POST',
        '/conversations',
        { listingId: await listing(host.token), text: 'Send me money' },
        traveller.token,
      )
    ).result!.id;
    const messageId = (
      (await (await request('GET', `/conversations/${conversation}`, undefined, host.token)).json()) as {
        messages: { id: string }[];
      }
    ).messages[0].id;

    const reported = await command('POST', `/messages/${messageId}/report`, { reason: 'A scam' }, host.token);
    expect(reported.status).toBe('SUCCESS');
    const reportId = reported.result!.id;

    let response = await request('GET', `/admin/reports/${reportId}`, undefined, admin.token);
    for (let attempt = 0; response.status === 404 && attempt < 200; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 5));
      response = await request('GET', `/admin/reports/${reportId}`, undefined, admin.token);
    }
    expect(response.status).toBe(200);
    const report = (await response.json()) as Record<string, string>;
    expect(report).toMatchObject({
      id: reportId,
      kind: 'message',
      subjectId: messageId,
      reporterId: host.id,
      reason: 'A scam',
      details: null,
      status: 'open',
      note: null,
      closedBy: null,
      closedAt: null,
    });
    expect(new Date(report.createdAt).toISOString()).toBe(report.createdAt);

    expect((await request('GET', `/admin/reports/${reportId}`, undefined, host.token)).status).toBe(403);
    expect((await request('GET', `/admin/reports/${reportId}`)).status).toBe(401);
  });
});

describe('Accounts → Moderation', () => {
  it('reads a report only for an account Accounts says is an administrator', async () => {
    const host = await account('mod-host-2@example.com', ['host']);
    const traveller = await account('mod-traveller-2@example.com', ['traveller']);
    const conversation = (
      await command('POST', '/conversations', { listingId: await listing(host.token), text: 'Hello' }, traveller.token)
    ).result!.id;
    const messageId = (
      (await (await request('GET', `/conversations/${conversation}`, undefined, host.token)).json()) as {
        messages: { id: string }[];
      }
    ).messages[0].id;
    const reportId = (await command('POST', `/messages/${messageId}/report`, { reason: 'Rude' }, host.token)).result!
      .id;

    const admin = await account(ADMIN, ['traveller']);
    let response = await request('GET', `/admin/reports/${reportId}`, undefined, admin.token);
    for (let attempt = 0; response.status === 404 && attempt < 200; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 5));
      response = await request('GET', `/admin/reports/${reportId}`, undefined, admin.token);
    }
    expect(response.status).toBe(200);
    expect((await request('GET', `/admin/reports/${reportId}`, undefined, traveller.token)).status).toBe(403);
  });
});
