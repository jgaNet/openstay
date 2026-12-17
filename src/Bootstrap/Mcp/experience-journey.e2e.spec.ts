import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

import { loadExposures } from './exposure';
import { operations } from './operations';
import { AkosteMcpServer, refusalOf, type McpSession } from './AkosteMcpServer';

/**
 * An organiser's experience created through an assistant (the experience-catalog storm), step by step from its checklist
 * (`get_experience_checklist`): drafted, described, placed, given its access and its price, published on the organiser's approval
 * granted on Akoste's page — which runs the publication (ADR 119), bound to the experience as it is (its digest) — and then found by
 * anyone's `search_experiences` around its place and on dates. A refusal names its rule; an engaging tool called without an approval
 * is refused by name before anything runs; a traveller reports it and an administrator reinstates it, on an approval too.
 */
let app: FastifyApplication;
let api: string;
const exposures = loadExposures(process.cwd());
const ADMIN = `mcp-experiences-admin-${Date.now()}@example.com`;

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;

beforeAll(async () => {
  const databaseUrl = await createEphemeralUrl();
  app = await createApplication({ databaseUrl, adminEmails: ADMIN });
  administrators = administratorSignUp(databaseUrl, ADMIN);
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

async function settled(operationId: string, token?: string): Promise<{ status: string; error?: string }> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; error?: string };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function account(email: string, roles: string[]): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', {
    email: administrators.address(email),
    password: 'a-long-password',
    roles,
  });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  await administrators.listed(email);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  return { token, id: me.id };
}

async function mcp(session: McpSession): Promise<{ client: Client; close(): Promise<void> }> {
  const server = new AkosteMcpServer({
    application: app,
    exposures,
    operations,
    logger: new ConsoleLogger({ debug: false }),
    session,
    info: { name: 'akoste', version: 'test' },
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'akoste-suite', version: 'test' });
  await client.connect(clientTransport);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

/** The person grants on Akoste's page: the operation runs then (ADR 119). */
async function grant(approvalId: string, token: string): Promise<void> {
  const accepted = await request('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, token);
  expect(accepted.status).toBe(202);
  expect((await settled(((await accepted.json()) as { operationId: string }).operationId, token)).status).toBe(
    'SUCCESS',
  );
}

type Checklist = {
  experienceId: string;
  status: string;
  progress: { done: number; total: number };
  steps: { key: string; done: boolean; required: boolean }[];
  publishBlockers: { code: string; message: string }[];
};
type Experience = { id: string; status: string; digest: string; suspendedAt: string | null; title: string | null };

const structured = (result: unknown) =>
  (result as { structuredContent?: unknown }).structuredContent as Record<string, unknown>;
const refusal = (result: unknown) => refusalOf(result as { isError?: boolean; content?: unknown[] });

// A point of its own, far from any other suite's experiences, so that the search finds this one alone.
const PLACE = {
  latitude: 43.2 + (Date.now() % 1000) / 10_000,
  longitude: 5.37,
  address: 'Calanque de Sormiou',
  city: 'Marseille',
  country: 'FR',
  timeZone: 'Europe/Paris',
};

describe('an experience created through an assistant (get_experience_checklist)', () => {
  it('drafts, completes and publishes it on the organiser’s approval, then anyone’s search finds it near its place', async () => {
    const organiser = await account(`experience-journey-${Date.now()}@example.com`, ['host']);
    const { client, close } = await mcp({
      auth: { subjectId: organiser.id, role: 'USER' },
      agent: { clientId: 'assistant-e', scopes: ['accommodation:read', 'accommodation:write'] },
    });
    const checklist = async (experienceId: string) => {
      const answered = await client.callTool({ name: 'get_experience_checklist', arguments: { experienceId } });
      expect(answered.isError).toBeFalsy();
      return structured(answered) as unknown as Checklist;
    };

    const drafted = await client.callTool({ name: 'draft_experience', arguments: {} });
    expect(drafted.isError).toBeFalsy();
    const { id: experienceId, status } = structured(drafted) as Experience;
    expect(status).toBe('draft');

    let now = await checklist(experienceId);
    expect(now.steps.filter(step => step.required).map(step => step.key)).toEqual([
      'description',
      'location',
      'access',
      'price',
    ]);
    expect(now.publishBlockers.map(blocker => blocker.code)).toEqual([
      'ExperienceDescriptionMissing',
      'ExperienceLocationMissing',
      'ExperienceAccessMissing',
      'ExperiencePriceMissing',
    ]);

    // A value the domain refuses is answered by its rule's name, behind the tool as behind the 202.
    expect(
      refusal(
        await client.callTool({
          name: 'describe_experience',
          arguments: { experienceId, defaultLanguage: 'fr', title: 'Sormiou', description: 'x', categories: ['moon'] },
        }),
      ),
    ).toMatchObject({ error: 'InvalidCategories' });
    const described = structured(
      await client.callTool({
        name: 'describe_experience',
        arguments: {
          experienceId,
          defaultLanguage: 'fr',
          title: 'Randonnée à Sormiou',
          description: 'Trois heures de marche jusqu’à la calanque.',
          categories: ['nature', 'sport'],
        },
      }),
    ) as Experience;
    expect(described).toMatchObject({ title: 'Randonnée à Sormiou', categories: ['nature', 'sport'] });
    expect(
      structured(await client.callTool({ name: 'locate_experience', arguments: { experienceId, ...PLACE } })),
    ).toMatchObject({ location: { city: 'Marseille', timeZone: 'Europe/Paris' } });
    expect(
      structured(await client.callTool({ name: 'set_experience_access', arguments: { experienceId, mode: 'free' } })),
    ).toMatchObject({ access: { mode: 'free', bookingUrl: null } });
    expect(
      structured(await client.callTool({ name: 'price_experience', arguments: { experienceId, free: true } })),
    ).toMatchObject({ price: { free: true, indicative: true } });

    now = await checklist(experienceId);
    expect(now.publishBlockers).toEqual([]);
    expect(now.status).toBe('draft');

    // Publishing without the organiser's approval is refused by name, before anything runs.
    expect(refusal(await client.callTool({ name: 'publish_experience', arguments: { experienceId } }))).toMatchObject({
      error: 'ApprovalRequired',
      status: 403,
    });
    expect(refusal(await client.callTool({ name: 'archive_experience', arguments: { experienceId } }))).toMatchObject({
      error: 'ApprovalRequired',
      status: 403,
    });

    // The organiser saw the experience as get_experience answers it, and said yes: the approval is bound to its digest.
    const shown = structured(
      await client.callTool({ name: 'get_experience', arguments: { experienceId } }),
    ) as Experience;
    const rest = (await (
      await request('GET', `/experiences/${experienceId}`, undefined, organiser.token)
    ).json()) as Experience;
    expect(shown.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(rest.digest).toBe(shown.digest);

    // An approval bound to another state of the experience is a mismatch: granting it fails it by name.
    const stale = structured(
      await client.callTool({
        name: 'request_approval',
        arguments: {
          operation: 'PublishExperience',
          intentionId: experienceId,
          digest: 'f'.repeat(64),
          expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        },
      }),
    ) as { id: string };
    await grant(stale.id, organiser.token);
    const failed = structured(
      await client.callTool({ name: 'wait_for_approval', arguments: { approvalId: stale.id } }),
    ) as { status: string; error?: { name: string } };
    expect(failed).toMatchObject({ status: 'failed', error: { name: 'ApprovalMismatch' } });

    const approval = structured(
      await client.callTool({
        name: 'request_approval',
        arguments: {
          operation: 'PublishExperience',
          intentionId: experienceId,
          digest: shown.digest,
          expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        },
      }),
    ) as { id: string; approveUrl: string };
    expect(approval.approveUrl).toContain(approval.id);
    await grant(approval.id, organiser.token);
    const executed = structured(
      await client.callTool({ name: 'wait_for_approval', arguments: { approvalId: approval.id } }),
    ) as { status: string };
    expect(executed.status).toBe('executed');
    // Called with the executed approval, the tool answers the experience without publishing it again.
    const published = await client.callTool({
      name: 'publish_experience',
      arguments: { experienceId, approvalId: approval.id },
    });
    expect(published.isError).toBeFalsy();
    expect(structured(published)).toMatchObject({ id: experienceId, status: 'published' });

    // Anyone finds it around its place and on dates (a place with no hours nor dates is found on every date).
    const anyone = await mcp({});
    const found = structured(
      await anyone.client.callTool({
        name: 'search_experiences',
        arguments: { lat: PLACE.latitude, lng: PLACE.longitude, radiusKm: 1, from: '2027-04-12', to: '2027-04-16' },
      }),
    ) as { experiences: { id: string; title: string; accessMode: string; schedule: string }[] };
    expect(found.experiences).toEqual([
      expect.objectContaining({ id: experienceId, title: 'Randonnée à Sormiou', accessMode: 'free', schedule: 'none' }),
    ]);
    expect(
      refusal(
        await anyone.client.callTool({ name: 'search_experiences', arguments: { lat: 'north', lng: PLACE.longitude } }),
      ),
    ).toMatchObject({ error: 'InvalidSearchPoint' });
    expect(
      structured(await anyone.client.callTool({ name: 'get_experience', arguments: { experienceId } })),
    ).toMatchObject({ id: experienceId, status: 'published' });
    await anyone.close();

    // Its own experiences, in every state; a dated occurrence scheduled, read back, and cancelled.
    expect(structured(await client.callTool({ name: 'get_my_experiences', arguments: {} }))).toMatchObject({
      items: [expect.objectContaining({ id: experienceId, status: 'published' })],
    });
    const scheduled = structured(
      await client.callTool({
        name: 'schedule_occurrences',
        arguments: { experienceId, start: '2027-04-13T09:00', end: '2027-04-13T12:00', capacity: 12 },
      }),
    ) as { ids: string[] };
    expect(scheduled.ids).toHaveLength(1);
    expect(
      structured(await client.callTool({ name: 'get_experience_occurrences', arguments: { experienceId } })),
    ).toMatchObject({ items: [{ id: scheduled.ids[0], status: 'scheduled', capacity: 12 }] });
    expect(
      structured(await client.callTool({ name: 'cancel_occurrence', arguments: { occurrenceId: scheduled.ids[0] } })),
    ).toEqual({ id: scheduled.ids[0] });
    expect(
      refusal(await client.callTool({ name: 'cancel_occurrence', arguments: { occurrenceId: scheduled.ids[0] } })),
    ).toMatchObject({ error: 'OccurrenceAlreadyCancelled' });
    await close();
  });

  it('lets a traveller report a published experience, and an administrator reinstate it on their approval once suspended', async () => {
    const organiser = await account(`experience-reported-${Date.now()}@example.com`, ['host']);
    const traveller = await account(`experience-reporter-${Date.now()}@example.com`, ['traveller']);
    const admin = await account(ADMIN, ['traveller']);
    const draft = await request('POST', '/experiences', {}, organiser.token);
    const experienceId = (
      (await settled(((await draft.json()) as { operationId: string }).operationId, organiser.token)) as {
        result?: { id: string };
      }
    ).result!.id;
    for (const [path, body] of [
      ['', { defaultLanguage: 'fr', title: 'Belvédère', description: 'Une vue sur la mer.', categories: ['nature'] }],
      ['/location', { ...PLACE, latitude: PLACE.latitude + 0.5 }],
      ['/access', { mode: 'free' }],
      ['/price', { free: true }],
    ] as const) {
      const accepted = await request('PUT', `/experiences/${experienceId}${path}`, body, organiser.token);
      expect(
        (await settled(((await accepted.json()) as { operationId: string }).operationId, organiser.token)).status,
      ).toBe('SUCCESS');
    }
    const publishing = await request('POST', `/experiences/${experienceId}/publish`, undefined, organiser.token);
    expect(
      (await settled(((await publishing.json()) as { operationId: string }).operationId, organiser.token)).status,
    ).toBe('SUCCESS');

    const reporter = await mcp({
      auth: { subjectId: traveller.id, role: 'USER' },
      agent: { clientId: 'assistant-t', scopes: ['accommodation:write'] },
    });
    expect(
      refusal(
        await reporter.client.callTool({ name: 'report_experience', arguments: { experienceId, reason: 'boring' } }),
      ),
    ).toMatchObject({ error: 'InvalidExperienceReportReason' });
    const report = structured(
      await reporter.client.callTool({
        name: 'report_experience',
        arguments: { experienceId, reason: 'unsafe', details: 'The path is closed by a landslide.' },
      }),
    ) as { id: string };
    expect(report.id).toEqual(expect.any(String));
    await reporter.close();

    // The administrator upholds the report: Experiences suspends the experience.
    const upheld = await request('POST', `/admin/reports/${report.id}/uphold`, { note: 'Checked' }, admin.token);
    expect(upheld.status).toBe(200);
    expect(await upheld.json()).toEqual({ id: report.id, status: 'upheld' });
    const moderator = await mcp({
      auth: { subjectId: admin.id, role: 'USER' },
      agent: { clientId: 'assistant-admin', scopes: ['moderation:read', 'moderation:write'] },
    });
    let suspended: Experience | null = null;
    for (let attempt = 0; attempt < 400 && !suspended?.suspendedAt; attempt++) {
      suspended = structured(
        await moderator.client.callTool({ name: 'get_experience', arguments: { experienceId } }),
      ) as Experience | null;
      if (!suspended?.suspendedAt) await new Promise(resolve => setTimeout(resolve, 5));
    }
    expect(suspended!.suspendedAt).toEqual(expect.any(String));

    expect(
      refusal(
        await moderator.client.callTool({
          name: 'reinstate_experience',
          arguments: { experienceId, note: 'The path is open again' },
        }),
      ),
    ).toMatchObject({ error: 'ApprovalRequired' });
    const approval = structured(
      await moderator.client.callTool({
        name: 'request_approval',
        arguments: {
          operation: 'ReinstateExperience',
          intentionId: experienceId,
          digest: suspended!.digest,
          expiresAt: new Date(Date.now() + 1800_000).toISOString(),
          arguments: { note: 'The path is open again' },
        },
      }),
    ) as { id: string };
    await grant(approval.id, admin.token);
    expect(
      structured(
        await moderator.client.callTool({ name: 'wait_for_approval', arguments: { approvalId: approval.id } }),
      ),
    ).toMatchObject({ status: 'executed' });
    expect(
      structured(
        await moderator.client.callTool({
          name: 'reinstate_experience',
          arguments: { experienceId, note: 'The path is open again', approvalId: approval.id },
        }),
      ),
    ).toEqual({ id: experienceId, status: 'published' });
    await moderator.close();
    const anyone = (await (await request('GET', `/experiences/${experienceId}`)).json()) as Experience;
    expect(anyone).toMatchObject({ status: 'published', suspendedAt: null });
  });
});

describe('Accounts → Experiences', () => {
  it('keeps the account its sign-up answered as the organiser, and publishes on the approval Accounts answered, by that same id', async () => {
    const email = `experience-link-${Date.now()}@example.com`;
    const signedUp = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['host'] });
    const signUp = (await settled(((await signedUp.json()) as { operationId: string }).operationId)) as {
      status: string;
      result?: { id: string };
    };
    expect(signUp.status).toBe('SUCCESS');
    const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
    const { token } = (await login.json()) as { token: string };
    const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
    if (signUp.result?.id) expect(signUp.result.id).toBe(me.id);

    // Experiences asks Accounts who the caller is to the experience (ExperienceOrganisers): the account itself.
    const drafted = await request('POST', '/experiences', {}, token);
    const experienceId = (
      (await settled(((await drafted.json()) as { operationId: string }).operationId, token)) as {
        result?: { id: string };
      }
    ).result!.id;
    for (const [path, body] of [
      ['', { defaultLanguage: 'en', title: 'Harbour walk', description: 'Two hours.', categories: ['culture'] }],
      ['/location', { ...PLACE, latitude: PLACE.latitude - 0.5 }],
      ['/access', { mode: 'free' }],
      ['/price', { free: true }],
    ] as const) {
      const accepted = await request('PUT', `/experiences/${experienceId}${path}`, body, token);
      expect((await settled(((await accepted.json()) as { operationId: string }).operationId, token)).status).toBe(
        'SUCCESS',
      );
    }
    const read = (await (
      await request('GET', `/experiences/${experienceId}`, undefined, token)
    ).json()) as Experience & {
      accountId: string;
    };
    expect(read).toMatchObject({ id: experienceId, accountId: me.id, status: 'draft' });

    // Accounts answers the approval's id; granting it announces ApprovalGranted, and Experiences publishes on that very approval.
    const asked = await request(
      'POST',
      '/accounts/me/approvals',
      {
        operation: 'PublishExperience',
        intentionId: experienceId,
        digest: read.digest,
        expiresAt: new Date(Date.now() + 1800_000).toISOString(),
      },
      token,
    );
    expect(asked.status).toBe(201);
    const approval = (await asked.json()) as { id: string };
    await grant(approval.id, token);
    let settledApproval: { status: string; result?: unknown } = { status: 'granted' };
    for (let attempt = 0; attempt < 400 && settledApproval.status === 'granted'; attempt++) {
      settledApproval = (await (
        await request('GET', `/accounts/me/approvals/${approval.id}`, undefined, token)
      ).json()) as { status: string; result?: unknown };
      if (settledApproval.status === 'granted') await new Promise(resolve => setTimeout(resolve, 5));
    }
    expect(settledApproval).toMatchObject({ status: 'executed', result: { id: experienceId } });
    expect(await (await request('GET', `/experiences/${experienceId}`)).json()).toMatchObject({
      id: experienceId,
      accountId: me.id,
      status: 'published',
    });
  });
});
