import { createHmac } from 'node:crypto';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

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
 * An administrator acting as an account through their assistant (ADR 125): the account found by its email, a session started with
 * start_acting_as on the administrator's approval (ADR 158), and from then on a host's tool, called with the token the administrator
 * signed in with, runs as the account on its listing; stop_acting_as and get_acting_session run as the administrator; once stopped,
 * the same tool is the administrator's again, and refused. A session the administrator started elsewhere, or for another assistant,
 * leaves an assistant's calls the administrator's own.
 */
let app: FastifyApplication;
let api: string;
const ADMIN = `mcp-acting-admin-${Date.now()}@example.com`;
const HOST = `mcp-acting-host-${Date.now()}@example.com`;
const REASON = 'The owner asked us to add the settings to their listing';
const exposures = loadExposures(process.cwd());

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
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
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

/** The RFC 6238 code of a base32 secret at the machine's step now, as an authenticator app shows it. */
function codeOf(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const key: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of secret) {
    value = ((value << 5) | alphabet.indexOf(char)) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      key.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
  const digest = createHmac('sha1', Buffer.from(key)).update(counter).digest();
  const offset = digest[19] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(binary % 1_000_000).padStart(6, '0');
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

/** The administrator asks for the approval through the assistant, and grants it on the page: the session starts then (ADR 158). */
async function approvedActing(
  client: Client,
  token: string,
  account: { id: string; digest: string },
  reason = REASON,
): Promise<string> {
  const asked = await client.callTool({
    name: 'request_approval',
    arguments: {
      operation: 'StartActingAs',
      intentionId: account.id,
      digest: account.digest,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      arguments: { reason },
    },
  });
  expect(asked.isError).toBeFalsy();
  const { id } = structured(asked) as { id: string };
  expect((await command('POST', `/accounts/me/approvals/${id}/grant`, undefined, token)).status).toBe('SUCCESS');
  const waited = structured(await client.callTool({ name: 'wait_for_approval', arguments: { approvalId: id } }));
  expect(waited).toMatchObject({ status: 'executed' });
  return id;
}

const structured = (result: unknown) => (result as { structuredContent?: Record<string, unknown> }).structuredContent!;
const refusal = (result: unknown) => refusalOf(result as { isError?: boolean; content?: unknown[] });

let administrator: { token: string; id: string } | undefined;

const SCOPES = ['moderation:read', 'moderation:write', 'accommodation:read', 'accommodation:write', 'profile:read'];

describe('acting as an account over MCP (ADR 125)', () => {
  it('runs the administrator’s calls as the account while the session is open, and as the administrator once stopped', async () => {
    const admin = await account(ADMIN, ['traveller']);
    administrator = admin;
    const host = await account(HOST, ['host']);
    const { secret } = (await (await request('POST', '/accounts/me/2fa', {}, admin.token)).json()) as {
      secret: string;
    };
    const confirmed = await request('POST', '/accounts/me/2fa/confirm', { code: codeOf(secret) }, admin.token);
    expect(confirmed.status).toBe(200);
    // Every session before ended with it: the administrator goes on with the token it was answered (ADR 155).
    admin.token = ((await confirmed.json()) as { token: string }).token;
    const listingId = (
      await command(
        'POST',
        '/listings',
        {
          title: 'A cabin',
          city: 'Porto',
          capacity: 2,
          nightlyPrice: 10000,
          cleaningFee: 0,
          cancellationPolicy: 'flexible',
        },
        host.token,
      )
    ).result!.id as string;

    const { client, close } = await mcp({
      auth: { subjectId: admin.id, role: 'USER' },
      agent: { clientId: 'assistant-admin', scopes: SCOPES, clientName: 'Claude' },
    });
    const declare = () =>
      client.callTool({ name: 'declare_settings', arguments: { listingId, settings: ['seaside'] } });

    // As themselves, the administrator may not change the host's listing.
    expect((await declare()).isError).toBe(true);
    expect(refusal(await client.callTool({ name: 'get_acting_session', arguments: {} }))).toMatchObject({
      error: 'NotFound',
      status: 404,
    });

    const found = structured(await client.callTool({ name: 'find_account_by_email', arguments: { email: HOST } }));
    expect(found).toEqual({
      id: host.id,
      email: HOST.toLowerCase(),
      roles: ['host'],
      twoFactor: false,
      suspended: false,
      digest: expect.stringMatching(/^[0-9a-f]{64}$/),
    });

    // Without the administrator's approval, nothing starts.
    expect(
      refusal(await client.callTool({ name: 'start_acting_as', arguments: { accountId: host.id, reason: REASON } })),
    ).toMatchObject({ error: 'ApprovalRequired', status: 403 });
    expect((await declare()).isError).toBe(true);

    // Granting starts it; the call with the approval answers the session without starting another.
    const approvalId = await approvedActing(client, admin.token, found as { id: string; digest: string });
    const started = await client.callTool({
      name: 'start_acting_as',
      arguments: { accountId: host.id, reason: REASON, approvalId },
    });
    expect(started.isError).toBeFalsy();
    const session = structured(started) as { id: string; accountId: string; endsAt: string };
    expect(session).toEqual({ id: expect.any(String), accountId: host.id, endsAt: expect.any(String) });

    // The same client, the same token: the host's tool now runs as the host, on the host's listing.
    const declared = await declare();
    expect(declared.isError).toBeFalsy();
    expect((structured(declared) as { settings?: string[] }).settings).toEqual(['seaside']);
    // Another assistant of the same administrator does not act through this session: its calls stay the administrator's.
    const other = await mcp({
      auth: { subjectId: admin.id, role: 'USER' },
      agent: { clientId: 'another-assistant', scopes: SCOPES },
    });
    expect(
      (await other.client.callTool({ name: 'declare_settings', arguments: { listingId, settings: ['quiet'] } }))
        .isError,
    ).toBe(true);
    expect(structured(await other.client.callTool({ name: 'get_my_account', arguments: {} }))).toMatchObject({
      id: admin.id,
    });
    await other.close();

    // Reading and stopping the session run as the administrator.
    expect(structured(await client.callTool({ name: 'get_acting_session', arguments: {} }))).toMatchObject({
      id: session.id,
      accountId: host.id,
      accountEmail: HOST.toLowerCase(),
      reason: REASON,
    });
    const stopped = await client.callTool({ name: 'stop_acting_as', arguments: {} });
    expect(stopped.isError).toBeFalsy();
    expect(structured(stopped)).toEqual({ id: session.id, endedAt: expect.any(String) });

    // Stopped: the same tool is the administrator's again, and refused.
    expect((await declare()).isError).toBe(true);
    expect(refusal(await client.callTool({ name: 'stop_acting_as', arguments: {} }))).toMatchObject({
      error: 'NotFound',
      status: 404,
    });

    // The audit log keeps the start and the end.
    const entries = (await (
      await request('GET', `/admin/audit?subjectId=${encodeURIComponent(host.id)}`, undefined, admin.token)
    ).json()) as { action: string; adminId: string }[];
    expect(entries.map(entry => entry.action)).toEqual(expect.arrayContaining(['acting-started', 'acting-ended']));
    await close();
  });

  it('serves the session’s own token over HTTP as the account, and refuses it once the session ended', async () => {
    // The administrator of the case before, whose two-factor authentication is on, with the token they signed in with then.
    const admin = administrator!;
    const host = await account(`mcp-acting-http-${Date.now()}@example.com`, ['host']);
    const started = await request('POST', '/admin/acting', { accountId: host.id, reason: REASON }, admin.token);
    expect(started.status).toBe(201);
    const session = (await started.json()) as { id: string; token: string };

    const headers = { authorization: `Bearer ${session.token}` };
    const client = new Client({ name: 'akoste-acting-http', version: 'test' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${app.address}/mcp`), { requestInit: { headers } }),
    );
    expect(structured(await client.callTool({ name: 'get_my_account', arguments: {} }))).toMatchObject({ id: host.id });
    expect(structured(await client.callTool({ name: 'get_acting_session', arguments: {} }))).toMatchObject({
      id: session.id,
      accountId: host.id,
    });
    expect(structured(await client.callTool({ name: 'stop_acting_as', arguments: {} }))).toMatchObject({
      id: session.id,
    });
    await client.close().catch(() => undefined);

    const refused = await fetch(`${app.address}/mcp`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(refused.status).toBe(401);
    expect(((await refused.json()) as { error: string }).error).toBe('ActingSessionEnded');
  });

  it('leaves an assistant’s calls the administrator’s while a session they started elsewhere is open (ADR 158)', async () => {
    const admin = administrator!;
    const host = await account(`mcp-acting-web-${Date.now()}@example.com`, ['host']);
    const started = await request('POST', '/admin/acting', { accountId: host.id, reason: REASON }, admin.token);
    expect(started.status).toBe(201);
    const session = (await started.json()) as { id: string };

    const { client, close } = await mcp({
      auth: { subjectId: admin.id, role: 'USER' },
      agent: { clientId: 'assistant-admin', scopes: SCOPES },
    });
    expect(structured(await client.callTool({ name: 'get_my_account', arguments: {} }))).toMatchObject({
      id: admin.id,
    });
    // The session itself is the administrator's to read and stop, as always.
    expect(structured(await client.callTool({ name: 'get_acting_session', arguments: {} }))).toMatchObject({
      id: session.id,
      accountId: host.id,
    });
    expect((await client.callTool({ name: 'stop_acting_as', arguments: {} })).isError).toBeFalsy();
    await close();
  });

  it('refuses the acting tools to anyone who is not an administrator, and runs nobody else’s calls as another account', async () => {
    const host = await account(`mcp-acting-other-${Date.now()}@example.com`, ['host']);
    const { client, close } = await mcp({
      auth: { subjectId: host.id, role: 'USER' },
      agent: { clientId: 'assistant-host', scopes: SCOPES },
    });

    for (const [name, args] of [
      ['find_account_by_email', { email: ADMIN }],
      ['get_acting_session', {}],
      ['stop_acting_as', {}],
    ] as const) {
      expect(refusal(await client.callTool({ name, arguments: args }))).toMatchObject({
        error: 'NotAllowed',
        status: 403,
      });
    }
    // Starting needs an approval first; one the host grants themselves is still refused by the rule.
    expect(
      refusal(await client.callTool({ name: 'start_acting_as', arguments: { accountId: host.id, reason: REASON } })),
    ).toMatchObject({ error: 'ApprovalRequired', status: 403 });
    const mine = structured(await client.callTool({ name: 'get_my_account', arguments: {} }));
    expect(mine).toMatchObject({ id: host.id });
    await close();
  });
});
