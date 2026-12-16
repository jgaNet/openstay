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
 * An administrator's message to accounts through an assistant (ADR 133): the audience counted with the digest it binds, the message
 * refused without the administrator's approval and sent once with it, to the accounts the approval names; the account reads it in
 * its conversation with the team and answers there, and the administrators read the answer; a host's assistant is refused.
 */
let app: FastifyApplication;
let api: string;
const ADMIN = `mcp-team-admin-${Date.now()}@example.com`;
const SITE = 'https://site.example';
const exposures = loadExposures(process.cwd());

beforeAll(async () => {
  app = await createApplication({
    databaseUrl: (suiteDatabaseUrl = await createEphemeralUrl()),
    adminEmails: ADMIN,
    webOrigins: [SITE],
  });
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

describe('the conversations with the Akoste team over MCP (ADR 133)', () => {
  it('counts the audience, sends on the approval, and reads the answer', async () => {
    const admin = await account(ADMIN, ['traveller']);
    const host = await account(`mcp-team-host-${Date.now()}@example.com`, ['host']);
    const traveller = await account(`mcp-team-traveller-${Date.now()}@example.com`, ['traveller']);
    const { client, close } = await mcp({
      auth: { subjectId: admin.id, role: 'USER' },
      agent: { clientId: 'assistant-admin', scopes: MODERATION },
    });
    const text = 'Bonjour, une question sur votre annonce.';
    const accountIds = [host.id, traveller.id];

    const counted = structured(
      await client.callTool({ name: 'count_audience', arguments: { kind: 'accounts', accountIds, text } }),
    ) as { recipients: number; unknown: string[]; digest: string };
    expect(counted).toMatchObject({ recipients: 2, unknown: [] });
    // The REST count answers the same digest (parity), whatever the order of the accounts.
    const rest = (await (
      await request(
        'GET',
        `/team-messages/audience?kind=accounts&accountIds=${[...accountIds].reverse().join(',')}&text=${encodeURIComponent(text)}`,
        undefined,
        admin.token,
      )
    ).json()) as { digest: string };
    expect(rest.digest).toBe(counted.digest);

    // Without an approval, refused at the transport.
    const unapproved = await client.callTool({
      name: 'message_accounts',
      arguments: { audience: { kind: 'accounts', accountIds }, text },
    });
    expect(unapproved.isError).toBe(true);
    expect(refusal(unapproved)).toMatchObject({ error: 'ApprovalRequired' });

    // Granting sends it, with the audience and the text the approval carries.
    const approvalId = await approved(client, admin.token, 'MessageAccounts', 'accounts', counted.digest, {
      text,
      accountIds,
    });
    const sent = await client.callTool({
      name: 'message_accounts',
      arguments: { audience: { kind: 'accounts', accountIds }, text, approvalId },
    });
    expect(refusal(sent)).toBeUndefined();
    expect(sent.isError).toBeFalsy();
    expect(structured(sent)).toMatchObject({ broadcastId: expect.any(String), recipients: 2 });

    // The traveller's assistant reads it as the team's, and answers.
    const own = await mcp({
      auth: { subjectId: traveller.id, role: 'USER' },
      agent: { clientId: 'assistant-traveller', scopes: ['message:read', 'message:write'] },
    });
    const mine = structured(await own.client.callTool({ name: 'get_my_team_conversation', arguments: {} })) as {
      id: string;
      unread: number;
      messages: { text: string; fromTeam: boolean }[];
    };
    expect(mine.unread).toBe(1);
    expect(mine.messages).toEqual([expect.objectContaining({ text, fromTeam: true })]);
    const answered = await own.client.callTool({ name: 'write_to_team', arguments: { text: 'Merci, je regarde.' } });
    expect(structured(answered)).toEqual({ conversationId: mine.id });
    await own.close();

    // The administrators read the answer, not yet read by any of them.
    const list = structured(await client.callTool({ name: 'list_team_conversations', arguments: {} })) as {
      items: { id: string; unread: number; lastMessage: { text: string; fromTeam: boolean } }[];
    };
    expect(list.items.find(each => each.id === mine.id)).toMatchObject({
      unread: 1,
      lastMessage: { text: 'Merci, je regarde.', fromTeam: false },
    });
    const one = structured(
      await client.callTool({ name: 'get_team_conversation', arguments: { conversationId: mine.id } }),
    ) as { messages: unknown[] };
    expect(one.messages).toHaveLength(2);
    await close();
  });

  it('refuses a host’s assistant, even with the scopes', async () => {
    const host = await account(`mcp-team-host2-${Date.now()}@example.com`, ['host']);
    const { client, close } = await mcp({
      auth: { subjectId: host.id, role: 'USER' },
      agent: { clientId: 'assistant-host', scopes: MODERATION },
    });
    const counted = await client.callTool({ name: 'count_audience', arguments: { kind: 'everyone' } });
    expect(refusal(counted)).toMatchObject({ error: 'NotAnAdministrator' });
    const listed = await client.callTool({ name: 'list_team_conversations', arguments: {} });
    expect(refusal(listed)).toMatchObject({ error: 'NotAnAdministrator' });
    await close();
  });
});
