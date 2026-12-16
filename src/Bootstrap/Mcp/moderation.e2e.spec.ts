import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { ConsoleLogger } from '@Architecture/Infrastructure/Logging/ConsoleLogger';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { loadExposures } from './exposure';
import { operations } from './operations';
import { AkosteMcpServer, refusalOf, type McpSession } from './AkosteMcpServer';
import { administratorSignUp, createEphemeralUrl } from '@Bootstrap/Fastify/administrators.testing';

/** Administrators sign up before their address is listed, and verify it (ADR 155): see administrators.testing. */
let administrators: ReturnType<typeof administratorSignUp>;
let suiteDatabaseUrl: string;

/**
 * An administrator's decisions through an assistant (ADR 117): the queues read under moderation:read, a verification request named
 * with its documents' page and never their content, each decision refused without the administrator's approval, run once with it,
 * and refused when the thing changed since; a host's assistant, even with the scopes, is refused by the handler; the REST reads
 * answer the same digests (parity).
 */
let app: FastifyApplication;
let api: string;
const ADMIN = `mcp-moderation-admin-${Date.now()}@example.com`;
/** A second administrator, who answers the appeal of a decision the first took (ADR 154). */
const SECOND_ADMIN = `mcp-moderation-admin-2-${Date.now()}@example.com`;
const SITE = 'https://site.example';
const exposures = loadExposures(process.cwd());

beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: `${ADMIN},${SECOND_ADMIN}`,
    webOrigins: [SITE],
  });
  administrators = administratorSignUp(suiteDatabaseUrl, `${ADMIN},${SECOND_ADMIN}`);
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

async function listing(token: string, publish: boolean): Promise<string> {
  const id = (
    await command(
      'POST',
      '/listings',
      {
        title: 'A place',
        city: 'Porto',
        capacity: 2,
        nightlyPrice: 10000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
      },
      token,
    )
  ).result!.id as string;
  if (publish) expect((await command('POST', `/listings/${id}/publish`, undefined, token)).status).toBe('SUCCESS');
  return id;
}

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0xe2, 0xe3]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

async function send(listingId: string, kind: string, name: string, bytes: Uint8Array, token: string) {
  const accepted = await fetch(`${api}/listings/${listingId}/verification-documents?kind=${kind}&name=${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${token}` },
    body: Buffer.from(bytes),
  });
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}

async function pendingVerification(host: { token: string }): Promise<string> {
  const listingId = await listing(host.token, false);
  await send(listingId, 'identity', 'passport.pdf', PDF, host.token);
  await send(listingId, 'home', 'bill.png', PNG, host.token);
  expect((await command('POST', `/listings/${listingId}/verification-request`, undefined, host.token)).status).toBe(
    'SUCCESS',
  );
  return listingId;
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

const MODERATION = ['moderation:read', 'moderation:write'];

async function approved(
  client: Client,
  token: string,
  operation: string,
  intentionId: string,
  digest: string,
  args?: Record<string, unknown>,
  { grant = true }: { grant?: boolean } = {},
): Promise<string> {
  const asked = await client.callTool({
    name: 'request_approval',
    arguments: {
      operation,
      intentionId,
      digest,
      expiresAt: new Date(Date.now() + 1800_000).toISOString(),
      ...(args ? { arguments: args } : {}),
    },
  });
  expect(asked.isError).toBeFalsy();
  const { id } = structured(asked) as { id: string };
  if (grant) await grantOf(token, id);
  return id;
}

/** The administrator grants on the page: the decision runs then (ADR 119). */
async function grantOf(token: string, approvalId: string): Promise<void> {
  expect((await command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, token)).status).toBe(
    'SUCCESS',
  );
}

describe('the administrators’ decisions over MCP (ADR 117)', () => {
  it('lists a verification request with its documents’ page, never their content, and verifies it on the approval', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account(`mcp-moderation-host-${Date.now()}@example.com`, ['host']);
    const listingId = await pendingVerification(host);
    const { client, close } = await mcp({
      auth: { subjectId: admin.id, role: 'USER' },
      agent: { clientId: 'assistant-admin', scopes: MODERATION },
    });

    const queue = structured(await client.callTool({ name: 'list_verification_requests', arguments: {} })) as {
      items: { listingId: string; digest: string; documentsPage: string; documents: Record<string, unknown>[] }[];
    };
    const request_ = queue.items.find(each => each.listingId === listingId)!;
    expect(request_.documentsPage).toBe(`${SITE}/admin/verifications/#${listingId}`);
    expect(request_.documents.map(each => each.name).sort()).toEqual(['bill.png', 'passport.pdf']);
    expect(JSON.stringify(queue)).not.toMatch(/bytes|base64|content/);
    // The REST queue answers the same digest (parity).
    const rest = (await (await request('GET', '/admin/verification-requests', undefined, admin.token)).json()) as {
      listingId: string;
      digest: string;
    }[];
    expect(rest.find(each => each.listingId === listingId)?.digest).toBe(request_.digest);

    const read = structured(await client.callTool({ name: 'get_listing_to_moderate', arguments: { listingId } }));
    expect(read).toMatchObject({
      listingId,
      verification: { status: 'pending' },
      verificationDigest: request_.digest,
      reinstatementDigest: null,
    });

    // Without an approval, refused at the transport.
    const unapproved = await client.callTool({ name: 'verify_listing', arguments: { listingId, note: 'Checked' } });
    expect(unapproved.isError).toBe(true);
    expect(refusal(unapproved)).toMatchObject({ error: 'ApprovalRequired' });

    const approvalId = await approved(client, admin.token, 'VerifyListing', listingId, request_.digest, {
      note: 'Identity and bill checked on the page',
    });
    const verified = await client.callTool({
      name: 'verify_listing',
      arguments: { listingId, note: 'Identity and bill checked on the page', approvalId },
    });
    expect(verified.isError).toBeFalsy();
    expect(structured(verified)).toMatchObject({ id: listingId, verifiedAt: expect.any(String) });

    // One approval runs one decision, once (ADR 119): granting decided it, and a call made with the approval answers that
    // decision again, as many times as it is called, without deciding anything twice.
    const again = await client.callTool({
      name: 'verify_listing',
      arguments: { listingId, note: 'Again', approvalId },
    });
    expect(again.isError).toBeFalsy();
    expect(structured(again)).toEqual(structured(verified));
    await close();
  });

  it('refuses a decision whose request was decided since the approval', async () => {
    const admin = await account(ADMIN, ['traveller']).catch(() => null);
    const login = await request('POST', '/accounts/login', { email: ADMIN, password: 'a-long-password' });
    const token = admin?.token ?? ((await login.json()) as { token: string }).token;
    const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
    const host = await account(`mcp-moderation-host2-${Date.now()}@example.com`, ['host']);
    const listingId = await pendingVerification(host);
    const { client, close } = await mcp({
      auth: { subjectId: me.id, role: 'USER' },
      agent: { clientId: 'assistant-admin', scopes: MODERATION },
    });
    const read = structured(await client.callTool({ name: 'get_listing_to_moderate', arguments: { listingId } })) as {
      verificationDigest: string;
    };
    const reason = { reason: 'The bill is not legible' };
    const approvalId = await approved(
      client,
      token,
      'RefuseListingVerification',
      listingId,
      read.verificationDigest,
      reason,
      {
        grant: false,
      },
    );

    // Another administrator verifies it meanwhile, over REST: the request the refusal was asked for is decided already, and
    // granting the refusal fails it as a mismatch.
    expect(
      (await request('POST', `/admin/listings/${listingId}/verify`, { note: 'Checked on the page' }, token)).status,
    ).toBe(200);
    await grantOf(token, approvalId);
    expect(structured(await client.callTool({ name: 'get_approval', arguments: { approvalId } }))).toMatchObject({
      status: 'failed',
      error: { name: 'ApprovalMismatch', status: 422 },
    });
    const refused = await client.callTool({
      name: 'refuse_listing_verification',
      arguments: { listingId, reason: 'The bill is not legible', approvalId },
    });
    expect(refusal(refused)).toMatchObject({ error: 'ApprovalMismatch' });
    await close();
  });

  it('dismisses and upholds a report on the approval, and reinstates the listing it suspended', async () => {
    const login = await request('POST', '/accounts/login', { email: ADMIN, password: 'a-long-password' });
    let token = login.ok ? ((await login.json()) as { token: string }).token : '';
    if (!token) token = (await account(ADMIN, ['traveller'])).token;
    const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
    const host = await account(`mcp-moderation-host3-${Date.now()}@example.com`, ['host']);
    const traveller = await account(`mcp-moderation-traveller-${Date.now()}@example.com`, ['traveller']);
    const other = await account(`mcp-moderation-other-${Date.now()}@example.com`, ['traveller']);
    const listingId = await listing(host.token, true);
    expect((await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token)).status).toBe(
      201,
    );
    const { client, close } = await mcp({
      auth: { subjectId: me.id, role: 'USER' },
      agent: { clientId: 'assistant-admin', scopes: MODERATION },
    });

    const reports = structured(await client.callTool({ name: 'list_reports', arguments: {} })) as {
      items: { id: string; subjectId: string; digest: string }[];
    };
    const report = reports.items.find(each => each.subjectId === listingId)!;
    const read = structured(await client.callTool({ name: 'get_report', arguments: { reportId: report.id } }));
    expect(read).toMatchObject({ id: report.id, status: 'open', digest: report.digest });

    // Granting dismisses it, with the note the approval carries: the report reads dismissed before the assistant calls, and the
    // approval executed, with the decision's answer, which the tool answers again.
    const dismissal = await approved(client, token, 'DismissReport', report.id, report.digest, {
      note: 'Nothing wrong found',
    });
    expect(structured(await client.callTool({ name: 'get_report', arguments: { reportId: report.id } }))).toMatchObject(
      {
        id: report.id,
        status: 'dismissed',
      },
    );
    expect(
      structured(await client.callTool({ name: 'get_approval', arguments: { approvalId: dismissal } })),
    ).toMatchObject({
      status: 'executed',
      arguments: { note: 'Nothing wrong found' },
      result: { id: report.id, status: 'dismissed' },
    });
    const dismissed = await client.callTool({
      name: 'dismiss_report',
      arguments: { reportId: report.id, note: 'Nothing wrong found', approvalId: dismissal },
    });
    expect(structured(dismissed)).toEqual({ id: report.id, status: 'dismissed' });

    // A second report, upheld: the listing is suspended, then reinstated on another approval.
    expect((await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, other.token)).status).toBe(201);
    const open = structured(await client.callTool({ name: 'list_reports', arguments: {} })) as {
      items: { id: string; subjectId: string; digest: string }[];
    };
    const reported = open.items.find(each => each.subjectId === listingId)!;
    const upholding = await approved(client, token, 'UpholdReport', reported.id, reported.digest, {
      note: 'The photos are someone else’s',
    });
    const upheld = await client.callTool({
      name: 'uphold_report',
      arguments: { reportId: reported.id, note: 'The photos are someone else’s', approvalId: upholding },
    });
    expect(structured(upheld)).toEqual({ id: reported.id, status: 'upheld' });

    let suspended: Record<string, unknown> = {};
    for (let attempt = 0; attempt < 200 && suspended.status !== 'suspended'; attempt++) {
      suspended = structured(await client.callTool({ name: 'get_listing_to_moderate', arguments: { listingId } }));
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(suspended).toMatchObject({ status: 'suspended', reinstatementDigest: expect.any(String) });
    const reinstatement = await approved(
      client,
      token,
      'ReinstateListing',
      listingId,
      suspended.reinstatementDigest as string,
      { note: 'The host proved the photos are theirs' },
    );
    const reinstated = await client.callTool({
      name: 'reinstate_listing',
      arguments: { listingId, note: 'The host proved the photos are theirs', approvalId: reinstatement },
    });
    expect(structured(reinstated)).toEqual({ id: listingId, status: 'published' });
    await close();
  });

  it('lets the host appeal an upheld decision, and another administrator reverse it on the approval (ADR 154)', async () => {
    const login = await request('POST', '/accounts/login', { email: ADMIN, password: 'a-long-password' });
    const adminToken = login.ok
      ? ((await login.json()) as { token: string }).token
      : (await account(ADMIN, ['traveller'])).token;
    const second = await account(SECOND_ADMIN, ['traveller']);
    const host = await account(`mcp-appeal-host-${Date.now()}@example.com`, ['host']);
    const traveller = await account(`mcp-appeal-traveller-${Date.now()}@example.com`, ['traveller']);
    const listingId = await listing(host.token, true);
    const made = await request('POST', `/listings/${listingId}/report`, { reason: 'scam' }, traveller.token);
    const { id: reportId } = (await made.json()) as { id: string };
    expect(
      (await request('POST', `/admin/reports/${reportId}/uphold`, { note: 'Not as shown' }, adminToken)).status,
    ).toBe(200);

    const owner = await mcp({
      auth: { subjectId: host.id, role: 'USER' },
      agent: { clientId: 'assistant-host', scopes: ['profile:write'] },
    });
    const appealed = await owner.client.callTool({
      name: 'appeal_report',
      arguments: { reportId, reason: 'The photos are of my flat' },
    });
    expect(structured(appealed)).toEqual({ id: reportId, appeal: 'open' });
    await owner.close();

    const { client, close } = await mcp({
      auth: { subjectId: second.id, role: 'USER' },
      agent: { clientId: 'assistant-admin-2', scopes: MODERATION },
    });
    const appeals = structured(await client.callTool({ name: 'list_appeals', arguments: {} })) as {
      items: { reportId: string; digest: string }[];
    };
    const appeal = appeals.items.find(each => each.reportId === reportId)!;
    expect(appeal).toBeDefined();
    expect(
      refusal(await client.callTool({ name: 'reverse_appeal', arguments: { reportId, note: 'They are his' } })),
    ).toMatchObject({ error: expect.any(String) });

    const reversal = await approved(client, second.token, 'ReverseAppeal', reportId, appeal.digest, {
      note: 'The host showed the photos are of the flat',
    });
    const reversed = await client.callTool({
      name: 'reverse_appeal',
      arguments: { reportId, note: 'The host showed the photos are of the flat', approvalId: reversal },
    });
    expect(structured(reversed)).toEqual({ id: reportId, appeal: 'reversed' });
    await close();
  });

  it('refuses a host’s assistant by the handler, even with the scopes, and an assistant without them at the transport', async () => {
    const host = await account(`mcp-moderation-host4-${Date.now()}@example.com`, ['host']);
    const withScopes = await mcp({
      auth: { subjectId: host.id, role: 'USER' },
      agent: { clientId: 'assistant-host', scopes: MODERATION },
    });
    const queue = await withScopes.client.callTool({ name: 'list_verification_requests', arguments: {} });
    expect(queue.isError).toBe(true);
    expect(refusal(queue)).toMatchObject({ error: 'NotAllowed' });
    const reports = await withScopes.client.callTool({ name: 'list_reports', arguments: {} });
    expect(refusal(reports)).toMatchObject({ error: 'NotAnAdministrator' });
    await withScopes.close();

    const without = await mcp({
      auth: { subjectId: host.id, role: 'USER' },
      agent: { clientId: 'assistant-host', scopes: ['accommodation:read'] },
    });
    const refused = await without.client.callTool({ name: 'list_reports', arguments: {} });
    expect(refusal(refused)).toMatchObject({ error: 'InsufficientScope', scope: 'moderation:read' });
    await without.close();
  });
});
