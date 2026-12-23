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
 * The feature reservations through an assistant (the feature-reservations storm, ADR 223), as the administrators' decisions of
 * Moderation are (ADR 117), on a catalogue the suite declares (the release's is empty): the reservable features read under
 * moderation:read with the digest an approval binds, the same digest REST answers; each decision refused without the administrator's
 * approval, run once with it on the page, and answered again from it; a host's assistant, even with the scopes, refused by the
 * handler; the features reserved now read by anyone, never to whom, and its own reservations by an account under profile:read.
 */
const ADMIN = `mcp-activations-admin-${Date.now()}@example.com`;
const OWNER = `mcp-activations-owner-${Date.now()}@example.com`;
const SOLO = `mcp-activations-solo-${Date.now()}@example.com`;
const FEATURES = [
  { name: 'group-quotes', description: 'Quotes for groups' },
  { name: 'night-desk', description: 'A night desk for arrivals' },
];
const MODERATION = ['moderation:read', 'moderation:write'];

let administrators: ReturnType<typeof administratorSignUp>;
let app: FastifyApplication;
let api: string;
const exposures = loadExposures(process.cwd());

beforeAll(async () => {
  const databaseUrl = await createEphemeralUrl();
  app = await createApplication({ databaseUrl, adminEmails: ADMIN, reservableFeatures: FEATURES });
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

type Settled = { status: string; error?: string; result?: Record<string, unknown> };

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
  const answer = (await accepted.json()) as { operationId?: string } & Settled;
  return answer.operationId ? settled(answer.operationId, token) : answer;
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

const structured = (result: unknown) => (result as { structuredContent?: Record<string, unknown> }).structuredContent!;
const refusal = (result: unknown) => refusalOf(result as { isError?: boolean; content?: unknown[] });
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

type Feature = { feature: string; state: string; until: string | null; beneficiaries: unknown[]; digest: string };

describe('the feature reservations over MCP (ADR 223)', () => {
  let admin: { token: string; id: string };
  let owner: { token: string; id: string };
  let solo: { token: string; id: string };
  let organisationId: string;
  let assistant: { client: Client; close(): Promise<void> };

  beforeAll(async () => {
    admin = await account(ADMIN, ['traveller']);
    owner = await account(OWNER, ['host']);
    solo = await account(SOLO, ['host']);
    organisationId = (await command('POST', '/organisations', { name: 'Azul Tours' }, owner.token)).result!
      .id as string;
    assistant = await mcp({
      auth: { subjectId: admin.id, role: 'USER' },
      agent: { clientId: 'assistant-admin', scopes: MODERATION },
    });
  });
  afterAll(() => assistant.close());

  /** The feature as the administrator's assistant reads it now. */
  const read = async (feature: string) =>
    structured(await assistant.client.callTool({ name: 'get_feature', arguments: { feature } })) as Feature;

  /** The administrator's approval, asked by the assistant and granted on the page, where the decision runs (ADR 119). */
  async function approved(operation: string, feature: string, args: Record<string, unknown>): Promise<string> {
    const { digest } = await read(feature);
    const asked = await assistant.client.callTool({
      name: 'request_approval',
      arguments: {
        operation,
        intentionId: feature,
        digest,
        expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        arguments: args,
      },
    });
    expect(asked.isError).toBeFalsy();
    const { id } = structured(asked) as { id: string };
    expect((await command('POST', `/accounts/me/approvals/${id}/grant`, undefined, admin.token)).status).toBe(
      'SUCCESS',
    );
    return id;
  }

  /** An approval asked on the digest given (the feature's now otherwise) and granted on the page: the refusal it failed on. */
  async function failedOn(operation: string, args: Record<string, unknown>, digest?: string): Promise<unknown> {
    const asked = await assistant.client.callTool({
      name: 'request_approval',
      arguments: {
        operation,
        intentionId: 'group-quotes',
        digest: digest ?? (await read('group-quotes')).digest,
        expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        arguments: args,
      },
    });
    const { id } = structured(asked) as { id: string };
    await command('POST', `/accounts/me/approvals/${id}/grant`, undefined, admin.token);
    const settledApproval = structured(
      await assistant.client.callTool({ name: 'get_approval', arguments: { approvalId: id } }),
    ) as { status: string; error?: { name: string } };
    expect(settledApproval.status).toBe('failed');
    return settledApproval.error?.name;
  }

  it('lists the reservable features with the digest REST answers, and refuses a name the code does not declare', async () => {
    const listed = structured(await assistant.client.callTool({ name: 'list_features', arguments: {} })) as {
      items: Feature[];
    };
    expect(listed.items.map(each => [each.feature, each.state])).toEqual([
      ['group-quotes', 'unreserved'],
      ['night-desk', 'unreserved'],
    ]);
    const rest = (await (await request('GET', '/admin/features', undefined, admin.token)).json()) as Feature[];
    expect(rest.map(each => each.digest)).toEqual(listed.items.map(each => each.digest));

    const unknown = await assistant.client.callTool({ name: 'get_feature', arguments: { feature: 'nothing-such' } });
    expect(refusal(unknown)).toMatchObject({ error: 'UnknownFeature', status: 404 });
  });

  it('reserves, adds, takes out, extends and opens a feature, each on the administrator’s approval, once', async () => {
    const until = inDays(90);
    const beneficiaries = [{ kind: 'organisation', id: organisationId }];

    // Without an approval, refused at the transport.
    const unapproved = await assistant.client.callTool({
      name: 'reserve_feature',
      arguments: { feature: 'group-quotes', beneficiaries, until },
    });
    expect(refusal(unapproved)).toMatchObject({ error: 'ApprovalRequired' });

    const reserving = await approved('ReserveFeature', 'group-quotes', { beneficiaries, until });
    const reserved = await assistant.client.callTool({
      name: 'reserve_feature',
      arguments: { feature: 'group-quotes', beneficiaries, until, approvalId: reserving },
    });
    expect(reserved.isError).toBeFalsy();
    expect(structured(reserved)).toMatchObject({ feature: 'group-quotes', state: 'reserved', beneficiaries });
    // The approval ran the decision once: called again with it, the tool answers that decision, deciding nothing twice.
    const again = await assistant.client.callTool({
      name: 'reserve_feature',
      arguments: { feature: 'group-quotes', beneficiaries, until, approvalId: reserving },
    });
    expect(structured(again)).toEqual(structured(reserved));

    const soloBeneficiary = { kind: 'account', id: solo.id };
    const adding = await approved('AddFeatureBeneficiary', 'group-quotes', { beneficiary: soloBeneficiary });
    const added = await assistant.client.callTool({
      name: 'add_feature_beneficiary',
      arguments: { feature: 'group-quotes', beneficiary: soloBeneficiary, approvalId: adding },
    });
    expect(structured(added)).toMatchObject({ beneficiaries: [...beneficiaries, soloBeneficiary] });

    // A signed-in account reads the reservations it benefits from; anyone reads the features reserved, never to whom.
    const mine = await mcp({
      auth: { subjectId: solo.id, role: 'USER' },
      agent: { clientId: 'assistant-solo', scopes: ['profile:read'] },
    });
    const own = structured(await mine.client.callTool({ name: 'get_my_reserved_features', arguments: {} })) as {
      items: { feature: string; beneficiaries: unknown[] }[];
    };
    expect(own.items).toEqual([expect.objectContaining({ feature: 'group-quotes', beneficiaries: [soloBeneficiary] })]);
    await mine.close();
    const anyone = await mcp({});
    const reservedNow = structured(await anyone.client.callTool({ name: 'list_reserved_features', arguments: {} })) as {
      items: Record<string, unknown>[];
    };
    expect(reservedNow.items).toEqual([
      { feature: 'group-quotes', description: 'Quotes for groups', until: expect.any(String) },
    ]);
    expect(JSON.stringify(reservedNow)).not.toContain(organisationId);
    await anyone.close();

    const removing = await approved('RemoveFeatureBeneficiary', 'group-quotes', { beneficiary: `account:${solo.id}` });
    const removed = await assistant.client.callTool({
      name: 'remove_feature_beneficiary',
      arguments: { feature: 'group-quotes', beneficiary: `account:${solo.id}`, approvalId: removing },
    });
    expect(structured(removed)).toMatchObject({ beneficiaries });

    const stale = (await read('group-quotes')).digest;
    const later = inDays(200);
    const extending = await approved('ExtendFeatureReservation', 'group-quotes', { until: later });
    const extended = await assistant.client.callTool({
      name: 'extend_feature_reservation',
      arguments: { feature: 'group-quotes', until: later, approvalId: extending },
    });
    expect(structured(extended)).toMatchObject({ state: 'reserved', until: new Date(later).toISOString() });

    // An approval binds the feature as it was read: one asked on the digest read before the extension fails on the page, and a
    // reservation past twelve months is refused by its rule; get_approval says which.
    expect(await failedOn('ExtendFeatureReservation', { until: inDays(250) }, stale)).toBe('ApprovalMismatch');
    expect(await failedOn('ExtendFeatureReservation', { until: inDays(500) })).toBe('ReservationTooLong');

    const opening = await approved('OpenFeature', 'group-quotes', {});
    const opened = await assistant.client.callTool({
      name: 'open_feature',
      arguments: { feature: 'group-quotes', approvalId: opening },
    });
    expect(structured(opened)).toMatchObject({ feature: 'group-quotes', state: 'open', beneficiaries: [] });
    expect(await read('group-quotes')).toMatchObject({ state: 'open', openedAt: expect.any(String) });
  });

  it('refuses a host’s assistant by the handler, even with the scopes, and an assistant without them at the transport', async () => {
    const withScopes = await mcp({
      auth: { subjectId: owner.id, role: 'USER' },
      agent: { clientId: 'assistant-host', scopes: MODERATION },
    });
    const listed = await withScopes.client.callTool({ name: 'list_features', arguments: {} });
    expect(refusal(listed)).toMatchObject({ error: 'NotAllowed', status: 403 });
    await withScopes.close();

    const without = await mcp({
      auth: { subjectId: admin.id, role: 'USER' },
      agent: { clientId: 'assistant-admin', scopes: ['profile:read'] },
    });
    const refused = await without.client.callTool({ name: 'list_features', arguments: {} });
    expect(refusal(refused)).toMatchObject({ error: 'InsufficientScope', scope: 'moderation:read' });
    await without.close();
  });
});
