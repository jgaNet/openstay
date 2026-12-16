import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * The relationships that carry an administrator's decision to Backoffice (ADR 70). Each makes the thing in the deciding context through the
 * API, keeps the id the request answered, and finds its audit entry through the API by that id: an entry written for the decision, with
 * the administrator, the action and the note the decision gave.
 */
const FIRST_ADMIN = 'audit-rel-admin-1@example.com';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: FIRST_ADMIN,
  });
  administrators = administratorSignUp(suiteDatabaseUrl, FIRST_ADMIN);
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

/** An administrator's decision answers once it is done: 200 with its outcome, a refusal named by its rule otherwise. */
async function decided(method: string, path: string, body: unknown, token: string): Promise<Response> {
  const res = await request(method, path, body, token);
  expect(res.status).toBe(200);
  return res;
}

type Entry = { id: string; at: string; adminId: string; action: string; subjectId: string; note: string | null };

/** The entries about a subject, read by the administrator; the decision's entry is written within a few seconds of its answer. */
async function entriesOf(subjectId: string, token: string, action: string): Promise<Entry[]> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const res = await request('GET', `/admin/audit?subjectId=${encodeURIComponent(subjectId)}`, undefined, token);
    const entries = (await res.json()) as Entry[];
    if (entries.some(each => each.action === action)) return entries;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error(`No ${action} entry for ${subjectId}`);
}

describe('Moderation → Backoffice', () => {
  it('writes the entry of a report dismissed, found by the reported listing id', async () => {
    const host = await account('audit-rel-host-1@example.com', ['host']);
    const reporter = await account('audit-rel-reporter-1@example.com', ['traveller']);
    const admin = await account(FIRST_ADMIN, ['traveller']);
    const listingId = await listing(host.token);

    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, reporter.token);
    expect(made.status).toBe(201);
    const reportId = ((await made.json()) as { id: string }).id;
    await decided('POST', `/admin/reports/${reportId}/dismiss`, { note: 'Fine' }, admin.token);

    const entries = await entriesOf(listingId, admin.token, 'report-dismissed');
    expect(entries.find(each => each.action === 'report-dismissed')).toMatchObject({
      adminId: admin.id,
      subjectId: listingId,
      note: 'Fine',
    });
  });
});

describe('Accounts → Backoffice', () => {
  it('writes the entries of an account suspended and reinstated, found by the account id', async () => {
    const host = await account('audit-rel-host-2@example.com', ['host']);
    const admin = await account(FIRST_ADMIN, ['traveller']);

    expect((await command('POST', `/admin/accounts/${host.id}/suspend`, { reason: 'Spam' }, admin.token)).status).toBe(
      'SUCCESS',
    );
    expect(
      (await command('POST', `/admin/accounts/${host.id}/reinstate`, { note: 'Appealed' }, admin.token)).status,
    ).toBe('SUCCESS');

    const entries = await entriesOf(host.id, admin.token, 'account-reinstated');
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: 'account-suspended', adminId: admin.id, subjectId: host.id, note: 'Spam' }),
        expect.objectContaining({
          action: 'account-reinstated',
          adminId: admin.id,
          subjectId: host.id,
          note: 'Appealed',
        }),
      ]),
    );
  });
});

describe('Listings → Backoffice', () => {
  it('writes the entry of a listing reinstated by moderation, found by the listing id', async () => {
    const host = await account('audit-rel-host-3@example.com', ['host']);
    const reporter = await account('audit-rel-reporter-3@example.com', ['traveller']);
    const admin = await account(FIRST_ADMIN, ['traveller']);
    const listingId = await listing(host.token);

    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'unsafe' }, reporter.token);
    const reportId = ((await made.json()) as { id: string }).id;
    await decided('POST', `/admin/reports/${reportId}/uphold`, { note: 'Breaks the rules' }, admin.token);
    await decided('POST', `/admin/listings/${listingId}/reinstate`, { note: 'Fixed' }, admin.token);

    const entries = await entriesOf(listingId, admin.token, 'listing-reinstated');
    expect(entries.find(each => each.action === 'listing-reinstated')).toMatchObject({
      adminId: admin.id,
      subjectId: listingId,
      note: 'Fixed',
    });
  });
});

describe('Accounts → Backoffice', () => {
  it('finds the entry of a suspension by the account id the suspension was made for, with the administrator who made it', async () => {
    const host = await account('audit-rel-host-4@example.com', ['host']);
    const admin = await account(FIRST_ADMIN, ['traveller']);

    const suspended = await command(
      'POST',
      `/admin/accounts/${host.id}/suspend`,
      { reason: 'Spam again' },
      admin.token,
    );
    expect(suspended.status).toBe('SUCCESS');

    const entries = await entriesOf(host.id, admin.token, 'account-suspended');
    expect(entries.find(each => each.action === 'account-suspended')).toMatchObject({
      adminId: admin.id,
      subjectId: host.id,
      note: 'Spam again',
    });
  });
});

describe('Moderation → Backoffice', () => {
  it('finds the entry of a report upheld by the reported listing, the report id the report answered being the one upheld', async () => {
    const host = await account('audit-rel-host-5@example.com', ['host']);
    const reporter = await account('audit-rel-reporter-5@example.com', ['traveller']);
    const admin = await account(FIRST_ADMIN, ['traveller']);
    const listingId = await listing(host.token);

    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'unsafe' }, reporter.token);
    expect(made.status).toBe(201);
    const reportId = ((await made.json()) as { id: string }).id;
    await decided('POST', `/admin/reports/${reportId}/uphold`, { note: 'Confirmed' }, admin.token);

    const entries = await entriesOf(listingId, admin.token, 'report-upheld');
    expect(entries.find(each => each.action === 'report-upheld')).toMatchObject({
      adminId: admin.id,
      subjectId: listingId,
      note: 'Confirmed',
    });
  });
});
