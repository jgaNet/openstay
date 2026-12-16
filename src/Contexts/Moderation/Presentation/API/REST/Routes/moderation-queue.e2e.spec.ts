import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * The moderation queue (request 64, ADR 66): the open reports, oldest first, that the administrators named in ADMIN_EMAILS read and
 * close. Closing one closes its subject's open reports with it; a closed report is closed once.
 */
const FIRST_ADMIN = 'queue-admin-1@example.com';
const SECOND_ADMIN = 'queue-admin-2@example.com';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: `${FIRST_ADMIN},${SECOND_ADMIN}`,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, `${FIRST_ADMIN},${SECOND_ADMIN}`);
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
  for (let attempt = 0; attempt < 200; attempt++) {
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

/** A signed-in account reports a listing it can see: answered at once, with the report's id. */
async function reportListing(listingId: string, token: string, body: unknown = { reason: 'scam' }): Promise<string> {
  const response = await request('POST', `/listings/${listingId}/report`, body, token);
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** Closes a report at once: `{ status, body }` as the answer is, a 200 with `{ id, status }` or a refusal named by its rule. */
async function close(verb: 'dismiss' | 'uphold', id: string, body: unknown, token?: string) {
  const response = await request('POST', `/admin/reports/${id}/${verb}`, body, token);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function readReport(id: string, token: string): Promise<Record<string, unknown>> {
  const response = await request('GET', `/admin/reports/${id}`, undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

async function queue(token: string): Promise<Record<string, unknown>[]> {
  const response = await request('GET', '/admin/reports', undefined, token);
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, unknown>[];
}

describe('The queue lists the open reports, oldest first', () => {
  it('lists a message and a listing report, each with its subject, reporter, reason, details and when', async () => {
    const host = await account('queue-host-1@example.com', ['host']);
    const traveller = await account('queue-traveller-1@example.com', ['traveller']);
    const stranger = await account('queue-stranger-1@example.com', ['traveller']);
    const admin = await account(FIRST_ADMIN, ['traveller']);
    const home = await listing(host.token);

    const conversation = (
      await command('POST', '/conversations', { listingId: home, text: 'Send me money' }, traveller.token)
    ).result!.id;
    const messageId = (
      (await (await request('GET', `/conversations/${conversation}`, undefined, host.token)).json()) as {
        messages: { id: string }[];
      }
    ).messages[0].id;
    const messageReport = (await command('POST', `/messages/${messageId}/report`, { reason: 'A scam' }, host.token))
      .result!.id;
    const listingReport = await reportListing(home, stranger.token, {
      reason: 'scam',
      details: 'Asks for a deposit',
    });

    let ours: Record<string, unknown>[] = [];
    for (let attempt = 0; attempt < 200; attempt++) {
      ours = (await queue(admin.token)).filter(each => [messageReport, listingReport].includes(each.id as string));
      if (ours.length === 2) break;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    expect(ours.map(each => each.id)).toEqual([messageReport, listingReport]);
    expect(ours[0]).toEqual({
      id: messageReport,
      kind: 'message',
      subjectId: messageId,
      reporterId: host.id,
      reason: 'A scam',
      details: null,
      createdAt: expect.any(String),
      // What an approval of a decision on it binds (ADR 117).
      digest: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(ours[1]).toEqual({
      id: listingReport,
      kind: 'listing',
      subjectId: home,
      reporterId: stranger.id,
      reason: 'scam',
      details: 'Asks for a deposit',
      createdAt: expect.any(String),
      digest: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(new Date(ours[0].createdAt as string).toISOString()).toBe(ours[0].createdAt);
  });

  it('answers 401 to nobody signed in, and 403 to anyone who is not an administrator', async () => {
    const host = await account('queue-host-2@example.com', ['host']);
    const stranger = await account('queue-stranger-2@example.com', ['traveller']);
    const home = await listing(host.token);
    const reportId = await reportListing(home, stranger.token);

    expect((await request('GET', '/admin/reports')).status).toBe(401);
    expect((await request('GET', '/admin/reports', undefined, stranger.token)).status).toBe(403);
    expect((await request('GET', `/admin/reports/${reportId}`, undefined, host.token)).status).toBe(403);
    expect((await close('dismiss', reportId, { note: 'Fine' }, stranger.token)).status).toBe(403);
    expect((await close('uphold', reportId, { note: 'Fine' }, host.token)).status).toBe(403);
    expect((await close('dismiss', reportId, { note: 'Fine' })).status).toBe(401);
  });
});

describe('Closing a report', () => {
  it('dismisses a report once, with its note; a closed report leaves the queue and reads as closed', async () => {
    const host = await account('queue-host-3@example.com', ['host']);
    const stranger = await account('queue-stranger-3@example.com', ['traveller']);
    const admin = await account(FIRST_ADMIN, ['traveller']);
    const home = await listing(host.token);
    const reportId = await reportListing(home, stranger.token);

    const dismissed = await close('dismiss', reportId, { note: 'Checked, it is fine' }, admin.token);
    expect(dismissed).toEqual({ status: 200, body: { id: reportId, status: 'dismissed' } });

    expect(await readReport(reportId, admin.token)).toMatchObject({
      id: reportId,
      status: 'dismissed',
      note: 'Checked, it is fine',
      closedBy: admin.id,
      closedAt: expect.any(String),
    });
    expect((await queue(admin.token)).map(each => each.id)).not.toContain(reportId);

    expect(await close('dismiss', reportId, { note: 'Again' }, admin.token)).toMatchObject({
      status: 422,
      body: { error: 'ReportAlreadyClosed' },
    });
    expect(await close('uphold', reportId, { note: 'Again' }, admin.token)).toMatchObject({
      status: 422,
      body: { error: 'ReportAlreadyClosed' },
    });
    expect(await readReport(reportId, admin.token)).toMatchObject({ status: 'dismissed', note: 'Checked, it is fine' });
  });

  it('refuses a note outside 1 to 500 characters by name, and a body with no note as a bad request', async () => {
    const host = await account('queue-host-4@example.com', ['host']);
    const stranger = await account('queue-stranger-4@example.com', ['traveller']);
    const admin = await account(FIRST_ADMIN, ['traveller']);
    const reportId = await reportListing(await listing(host.token), stranger.token);

    expect(await close('uphold', reportId, { note: '' }, admin.token)).toMatchObject({
      status: 422,
      body: { error: 'InvalidClosingNote' },
    });
    expect(await close('uphold', reportId, { note: 'a'.repeat(501) }, admin.token)).toMatchObject({
      status: 422,
      body: { error: 'InvalidClosingNote' },
    });
    expect((await close('uphold', reportId, {}, admin.token)).status).toBe(400);
    expect((await readReport(reportId, admin.token)).status).toBe('open');
  });

  it('closes every open report of one listing with the decision, and the reports of another listing stay open', async () => {
    const host = await account('queue-host-5@example.com', ['host']);
    const first = await account('queue-stranger-5a@example.com', ['traveller']);
    const second = await account('queue-stranger-5b@example.com', ['traveller']);
    const third = await account('queue-stranger-5c@example.com', ['traveller']);
    const admin = await account(FIRST_ADMIN, ['traveller']);
    const home = await listing(host.token);
    const reports = [
      await reportListing(home, first.token),
      await reportListing(home, second.token),
      await reportListing(home, third.token),
    ];

    expect(await close('uphold', reports[1], { note: 'Confirmed' }, admin.token)).toEqual({
      status: 200,
      body: { id: reports[1], status: 'upheld' },
    });
    for (const id of reports) {
      expect(await readReport(id, admin.token)).toMatchObject({
        status: 'upheld',
        note: 'Confirmed',
        closedBy: admin.id,
      });
    }
    const waiting = (await queue(admin.token)).map(each => each.id);
    expect(reports.some(id => waiting.includes(id))).toBe(false);

    // An upheld listing is suspended by moderation, so no one who can see it reports it again (feature 65): the report of another
    // listing, which is not upheld, stays open and the upheld reports stay closed.
    const other = await listing(host.token);
    const elsewhere = await reportListing(other, first.token);
    expect(await readReport(elsewhere, admin.token)).toMatchObject({ status: 'open', note: null, closedAt: null });
    const open = (await queue(admin.token)).map(each => each.id);
    expect(open).toContain(elsewhere);
    expect(open.filter(id => reports.includes(id as string))).toEqual([]);
  });

  it('lets one of two administrators close a report that both close at the same moment', async () => {
    const host = await account('queue-host-6@example.com', ['host']);
    const stranger = await account('queue-stranger-6@example.com', ['traveller']);
    const first = await account(FIRST_ADMIN, ['traveller']);
    const second = await account(SECOND_ADMIN, ['traveller']);
    const reportId = await reportListing(await listing(host.token), stranger.token);

    const [a, b] = await Promise.all([
      close('dismiss', reportId, { note: 'Fine by me' }, first.token),
      close('uphold', reportId, { note: 'Not fine' }, second.token),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 422]);
    const refused = a.status === 422 ? a : b;
    expect(refused.body).toMatchObject({ error: 'ReportAlreadyClosed' });

    const winner = a.status === 200 ? first : second;
    expect(await readReport(reportId, first.token)).toMatchObject({ closedBy: winner.id });
  });
});
