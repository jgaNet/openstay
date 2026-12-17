import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/**
 * An experience reported, suspended, reinstated, and archived with its closed account, over HTTP against a real PostgreSQL (the
 * experience-catalog storm): a signed-in account reports a published experience in Moderation's API by the id Experiences answered;
 * an administrator upholds the report, and Experiences suspends that experience, which leaves the search; an administrator reinstates
 * it, which the audit log keeps under the same id; an account that closes has the experiences it drafted for itself archived, and
 * those of an organisation stay.
 */
const ADMIN = `experience-moderation-admin-${Date.now()}@example.com`;
/** The administrator who answers an appeal: another than the one who decided (ADR 154). */
const SECOND_ADMIN = `experience-moderation-admin-2-${Date.now()}@example.com`;

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  const databaseUrl = await createEphemeralUrl();
  app = await createApplication({ databaseUrl, adminEmails: `${ADMIN},${SECOND_ADMIN}` });
  administrators = administratorSignUp(databaseUrl, `${ADMIN},${SECOND_ADMIN}`);
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

type Settled = { status: string; result?: Record<string, unknown>; error?: string };

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

const read = async <T>(path: string, token?: string): Promise<{ status: number; body: T }> => {
  const response = await request('GET', path, undefined, token);
  return { status: response.status, body: (await response.json()) as T };
};

async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

type Person = { token: string; id: string };

let accounts = 0;
async function account(email = `experience-moderation-${++accounts}-${Date.now()}@example.com`): Promise<Person> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles: ['host'],
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const token = ((await login.json()) as { token: string }).token;
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

/** A point of its own for each test, so that the searches never meet. */
let places = 0;
const nowhere = () => ({ latitude: -30 - ++places * 0.5, longitude: 100 + (Date.now() % 1000) / 100 });

/** An experience drafted by `token` (for `organisationId` when given), ready and published unless said otherwise: its id. */
async function experience(
  token: string,
  where: { latitude: number; longitude: number },
  { organisationId = undefined as string | undefined, publish = true } = {},
): Promise<string> {
  const drafted = await command('POST', '/experiences', organisationId ? { organisationId } : {}, token);
  expect(drafted.status).toBe('SUCCESS');
  const id = drafted.result!.id as string;
  const description = {
    defaultLanguage: 'fr',
    title: 'Balade en kayak',
    description: 'Deux heures autour du port',
    categories: ['nature'],
  };
  const place = { ...where, address: 'Quai', city: 'La Rochelle', country: 'FR', timeZone: 'Europe/Paris' };
  expect((await command('PUT', `/experiences/${id}`, description, token)).status).toBe('SUCCESS');
  expect((await command('PUT', `/experiences/${id}/location`, place, token)).status).toBe('SUCCESS');
  expect((await command('PUT', `/experiences/${id}/access`, { mode: 'free' }, token)).status).toBe('SUCCESS');
  expect((await command('PUT', `/experiences/${id}/price`, { free: true }, token)).status).toBe('SUCCESS');
  if (publish) expect((await command('POST', `/experiences/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

const found = async (where: { latitude: number; longitude: number }) =>
  (
    await read<{ experiences: { id: string }[] }>(
      `/experiences?lat=${where.latitude}&lng=${where.longitude}&radiusKm=5`,
    )
  ).body.experiences.map(each => each.id);

/** A reaction runs once the decision is durable: the test waits for what it changes. */
async function eventually(check: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('The state expected was never reached');
}

type Entry = { adminId: string; action: string; subjectId: string; note: string | null };

/** The audit entries about a subject, read by the administrator, once the one of `action` is written. */
async function entriesOf(subjectId: string, token: string, action: string): Promise<Entry[]> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const entries = (await read<Entry[]>(`/admin/audit?subjectId=${encodeURIComponent(subjectId)}`, token)).body;
    if (entries.some(each => each.action === action)) return entries;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error(`No ${action} entry for ${subjectId}`);
}

/** A report of the experience made by `reporter` and upheld by the administrator: the report's id. */
async function reportedAndUpheld(experienceId: string, reporter: Person, admin: Person): Promise<string> {
  const made = await request('POST', `/experiences/${experienceId}/report`, { reason: 'scam' }, reporter.token);
  expect(made.status).toBe(201);
  const { id: reportId } = (await made.json()) as { id: string };
  const upheld = await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'A scam' }, admin.token);
  expect(upheld.status).toBe(200);
  return reportId;
}

describe('Experiences → Moderation', () => {
  it('reports a published experience by the id Experiences answered, once per account, never by its organiser side', async () => {
    const organiser = await account();
    const reporter = await account();
    const admin = await account(ADMIN);
    const id = await experience(organiser.token, nowhere());
    const draft = await experience(organiser.token, nowhere(), { publish: false });

    const made = await request(
      'POST',
      `/experiences/${id}/report`,
      { reason: 'scam', details: 'Cash only' },
      reporter.token,
    );
    expect(made.status).toBe(201);
    const { id: reportId } = (await made.json()) as { id: string };
    expect(reportId).not.toBe(id);
    expect((await read(`/admin/reports/${reportId}`, admin.token)).body).toMatchObject({
      kind: 'experience',
      subjectId: id,
      reporterId: reporter.id,
      reason: 'scam',
      details: 'Cash only',
      status: 'open',
    });
    expect(
      (await read<{ id: string; kind: string }[]>('/admin/reports', admin.token)).body.find(
        each => each.id === reportId,
      ),
    ).toMatchObject({ kind: 'experience', subjectId: id });

    const again = await request('POST', `/experiences/${id}/report`, { reason: 'unsafe' }, reporter.token);
    expect(again.status).toBe(422);
    expect(await again.json()).toMatchObject({ error: 'ExperienceAlreadyReported' });

    const own = await request('POST', `/experiences/${id}/report`, { reason: 'scam' }, organiser.token);
    expect(own.status).toBe(422);
    expect(await own.json()).toMatchObject({ error: 'CannotReportThisExperience' });

    const badReason = await request('POST', `/experiences/${id}/report`, { reason: 'boring' }, admin.token);
    expect(await badReason.json()).toMatchObject({ error: 'InvalidExperienceReportReason' });

    const unseen = await request('POST', `/experiences/${draft}/report`, { reason: 'scam' }, reporter.token);
    expect(unseen.status).toBe(404);
    expect((await request('POST', `/experiences/${id}/report`, { reason: 'scam' })).status).toBe(401);
  });
});

describe('Accounts → Moderation', () => {
  it('refuses the members of the organisation Accounts made, by the id it answered, to report its experience, and no one else', async () => {
    const owner = await account();
    const organisationId = (await command('POST', '/organisations', { name: 'Kayak Club' }, owner.token)).result!
      .id as string;
    const viewer = await account();
    const viewerEmail = (await read<{ email: string }>('/accounts/me', viewer.token)).body.email;
    expect(
      (
        await command(
          'POST',
          `/organisations/${organisationId}/members`,
          { email: viewerEmail, role: 'viewer' },
          owner.token,
        )
      ).status,
    ).toBe('SUCCESS');
    const stranger = await account();
    const id = await experience(owner.token, nowhere(), { organisationId });

    for (const member of [owner, viewer]) {
      const refused = await request('POST', `/experiences/${id}/report`, { reason: 'scam' }, member.token);
      expect(refused.status).toBe(422);
      expect(await refused.json()).toMatchObject({ error: 'CannotReportThisExperience' });
    }
    expect((await request('POST', `/experiences/${id}/report`, { reason: 'scam' }, stranger.token)).status).toBe(201);
  });
});

describe('Moderation → Experiences', () => {
  it('suspends the experience upheld, found by the id the report named it with: out of the search, read by its organiser side and the administrators only', async () => {
    const organiser = await account();
    const reporter = await account();
    const admin = await account(ADMIN);
    const where = nowhere();
    const id = await experience(organiser.token, where);
    expect(await found(where)).toEqual([id]);

    await reportedAndUpheld(id, reporter, admin);
    await eventually(async () => (await read(`/experiences/${id}`)).status === 404);
    expect(await found(where)).toEqual([]);
    expect((await read(`/experiences/${id}`, reporter.token)).status).toBe(404);
    const seen = await read<{ status: string; suspendedAt: string | null }>(`/experiences/${id}`, organiser.token);
    expect(seen).toMatchObject({ status: 200, body: { status: 'published', suspendedAt: expect.any(String) } });
    expect((await read(`/experiences/${id}`, admin.token)).status).toBe(200);

    // Its organiser keeps its own choices, and may not publish it while it is suspended.
    expect((await command('POST', `/experiences/${id}/unpublish`, undefined, organiser.token)).status).toBe('SUCCESS');
    expect(await command('POST', `/experiences/${id}/publish`, undefined, organiser.token)).toMatchObject({
      status: 'ERROR',
      error: 'ExperienceIsSuspendedByModeration',
    });
  });
});

describe('Moderation → Experiences, on appeal (ADR 154)', () => {
  it('is appealed by its organiser, reversed by another administrator, and shown again, found by the same id', async () => {
    const organiser = await account();
    const reporter = await account();
    const admin = await account(ADMIN);
    const second = await account(SECOND_ADMIN);
    const where = nowhere();
    const id = await experience(organiser.token, where);
    const reportId = await reportedAndUpheld(id, reporter, admin);
    await eventually(async () => (await read(`/experiences/${id}`)).status === 404);

    // Only its organiser appeals the decision; the reporter may not.
    const byReporter = await request('POST', `/reports/${reportId}/appeal`, { reason: 'Mine' }, reporter.token);
    expect({ status: byReporter.status, body: await byReporter.json() }).toMatchObject({
      status: 422,
      body: { error: 'NotTheOwner' },
    });
    const appealed = await request('POST', `/reports/${reportId}/appeal`, { reason: 'It is real' }, organiser.token);
    expect({ status: appealed.status, body: await appealed.json() }).toEqual({
      status: 200,
      body: { id: reportId, appeal: 'open' },
    });
    const appeals = (await read<Record<string, unknown>[]>('/admin/appeals', second.token)).body;
    expect(appeals).toContainEqual(
      expect.objectContaining({ reportId, kind: 'experience', subjectId: id, ownerId: organiser.id }),
    );

    // The administrator who decided does not answer; another reverses it, and Experiences shows it again.
    const byDecider = await request(
      'POST',
      `/admin/reports/${reportId}/appeal/reverse`,
      { note: 'Checked' },
      admin.token,
    );
    expect({ status: byDecider.status, body: await byDecider.json() }).toMatchObject({
      status: 422,
      body: { error: 'CannotAnswerOwnDecision' },
    });
    const reversed = await request(
      'POST',
      `/admin/reports/${reportId}/appeal/reverse`,
      { note: 'Checked' },
      second.token,
    );
    expect({ status: reversed.status, body: await reversed.json() }).toEqual({
      status: 200,
      body: { id: reportId, appeal: 'reversed' },
    });
    await eventually(async () => (await read(`/experiences/${id}`)).status === 200);
    expect((await read<{ status: string; suspendedAt: string | null }>(`/experiences/${id}`)).body).toMatchObject({
      status: 'published',
      suspendedAt: null,
    });
    expect(await found(where)).toEqual([id]);
  });
});

describe('Experiences → Backoffice', () => {
  it('reinstates the experience by an administrator, shown again, the decision found in the audit log by the experience id', async () => {
    const organiser = await account();
    const reporter = await account();
    const admin = await account(ADMIN);
    const where = nowhere();
    const id = await experience(organiser.token, where);

    expect(await command('POST', `/admin/experiences/${id}/reinstate`, { note: 'Fine' }, admin.token)).toMatchObject({
      status: 'ERROR',
      error: 'ExperienceNotSuspendedByModeration',
    });
    await reportedAndUpheld(id, reporter, admin);
    await eventually(async () => (await found(where)).length === 0);

    expect(
      await command('POST', `/admin/experiences/${id}/reinstate`, { note: 'Fixed' }, organiser.token),
    ).toMatchObject({ status: 'ERROR', error: 'NotAllowed' });
    expect(await command('POST', `/admin/experiences/${id}/reinstate`, { note: '' }, admin.token)).toMatchObject({
      status: 'ERROR',
      error: 'InvalidReinstatementNote',
    });
    expect((await request('POST', `/admin/experiences/${id}/reinstate`, { note: 'Fixed' })).status).toBe(401);

    expect(await command('POST', `/admin/experiences/${id}/reinstate`, { note: 'Fixed' }, admin.token)).toMatchObject({
      status: 'SUCCESS',
      result: { id, status: 'published' },
    });
    expect(await found(where)).toEqual([id]);
    expect((await read<{ suspendedAt: string | null }>(`/experiences/${id}`)).body.suspendedAt).toBeNull();

    const entries = await entriesOf(id, admin.token, 'experience-reinstated');
    expect(entries.find(each => each.action === 'experience-reinstated')).toMatchObject({
      adminId: admin.id,
      subjectId: id,
      note: 'Fixed',
    });
  });
});

describe('Accounts → Experiences', () => {
  it('archives the experiences a closed account drafted for itself, found by their ids, and keeps its organisation’s', async () => {
    const stranger = await account();
    const owner = await account();
    const organisationId = (await command('POST', '/organisations', { name: 'Voile La Rochelle' }, owner.token)).result!
      .id as string;
    const manager = await account();
    const managerEmail = (await read<{ email: string }>('/accounts/me', manager.token)).body.email;
    expect(
      (
        await command(
          'POST',
          `/organisations/${organisationId}/members`,
          { email: managerEmail, role: 'manager' },
          owner.token,
        )
      ).status,
    ).toBe('SUCCESS');
    const own = await experience(manager.token, nowhere());
    const organisations = await experience(manager.token, nowhere(), { organisationId });

    expect((await request('POST', '/accounts/me/close', {}, manager.token)).status).toBe(200);

    // Its own published experience is archived: read by nobody but its organiser side, which is gone.
    await eventually(async () => (await read(`/experiences/${own}`)).status === 404);
    expect((await read(`/experiences/${own}`, stranger.token)).status).toBe(404);
    expect((await read<{ status: string }>(`/experiences/${organisations}`)).body.status).toBe('published');
    const ofTheOrganisation = (await read<{ id: string; status: string }[]>('/my/experiences', owner.token)).body;
    expect(ofTheOrganisation.find(each => each.id === organisations)).toMatchObject({ status: 'published' });
  });
});
