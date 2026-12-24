import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

import { loadExposures } from './exposure';
import { refusalOf, UI_EXTENSION } from './AkosteMcpServer';

/**
 * The MCP server over Streamable HTTP (ADR 105): one endpoint beside the API, stateless, serving the same catalogue as
 * STDIO; the caller is the account the request's token names (ADR 103), held to the scopes and the delegation (ADR 104); a
 * token that proves nothing is a 401 at the HTTP layer and never served as anonymous; a browser page of another origin is
 * refused; the server opens no stream. The authorization server is stood in for: `delegated:<subject>:<email>:<client>:<scopes>`.
 */
const ISSUER = 'https://tenant.example.auth0.com/';
const RESOURCE = 'https://api.akoste.example/mcp';
const WEB_ORIGIN = 'https://app.akoste.example';

const authorizationServer = {
  async verify(token: string) {
    const [kind, subject, email, client, ...scopes] = token.split(':');
    if (kind !== 'delegated' || !subject) return null;
    return {
      issuer: ISSUER,
      subject,
      email: email || null,
      emailVerified: true,
      clientId: client || 'assistant-1',
      scopes: (scopes.length ? scopes.join(':') : 'booking:read').split(',').filter(Boolean),
      expiresAt: new Date(Date.now() + 3600_000),
      tokenId: null,
    };
  },
};

const codes: string[] = [];
const queuedCodes = { propose: () => codes.shift() ?? '000000' };
const exposures = loadExposures(process.cwd());

let app: FastifyApplication;
let api: string;
let endpoint: URL;
beforeAll(async () => {
  app = await createApplication({
    emailVerificationCodes: queuedCodes,
    delegatedTokens: authorizationServer,
    authorizationServerDomain: 'tenant.example.auth0.com',
    mcpResource: RESOURCE,
    webOrigins: [WEB_ORIGIN],
    openaiAppsChallenge: 'the-token-the-directory-handed-at-submission',
  });
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
  endpoint = new URL(`${app.address}/mcp`);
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

async function settled(operationId: string, token?: string): Promise<{ status: string; result?: { id: string } }> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; result?: { id: string } };
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}

async function command(method: string, path: string, body: unknown, token: string) {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  const record = await settled(((await accepted.json()) as { operationId: string }).operationId, token);
  expect(record.status).toBe('SUCCESS');
  return record;
}

async function account(
  email: string,
  roles: string[],
  { verified = false } = {},
): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  if (verified) {
    codes.push('424242');
    await command('POST', '/accounts/me/email/verify-request', {}, token);
    await command('POST', '/accounts/me/email/verify', { code: '424242' }, token);
  }
  return { token, id: me.id };
}

/** An MCP client over the endpoint, with the headers a request carries. */
async function connect(headers: Record<string, string> = {}): Promise<{ client: Client; close(): Promise<void> }> {
  const transport = new StreamableHTTPClientTransport(endpoint, { requestInit: { headers } });
  const client = new Client({ name: 'akoste-http-suite', version: 'test' });
  await client.connect(transport);
  return { client, close: () => client.close() };
}

const structured = (result: unknown) =>
  (result as { structuredContent?: unknown }).structuredContent as Record<string, unknown>;
const refusal = (result: unknown) => refusalOf(result as { isError?: boolean; content?: unknown[] });

/** A raw JSON-RPC request to the endpoint, for what the SDK's client would not send. */
const rpc = (headers: Record<string, string>, body: unknown = { jsonrpc: '2.0', id: 1, method: 'tools/list' }) =>
  fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify(body),
  });

describe('the MCP server over Streamable HTTP (POST /mcp)', () => {
  let listingId: string;
  const city = `Httpville-${Date.now()}`;

  beforeAll(async () => {
    const host = await account(`http-host-${Date.now()}@example.com`, ['host']);
    const drafted = await command(
      'POST',
      '/listings',
      {
        title: 'A place by the canal',
        city,
        capacity: 3,
        nightlyPrice: 10000,
        cleaningFee: 1000,
        cancellationPolicy: 'flexible',
      },
      host.token,
    );
    listingId = drafted.result!.id;
    await command('POST', `/listings/${listingId}/publish`, undefined, host.token);
  });

  it('says who it is when a client connects: akoste, which a person reads as Akoste', async () => {
    const { client, close } = await connect();
    expect(client.getServerVersion()).toMatchObject({ name: 'akoste', title: 'Akoste' });
    await close();
  });

  it('serves the catalogue STDIO serves, anonymous, and the public tools as REST answers them', async () => {
    const { client, close } = await connect();
    const tools = (await client.listTools()).tools;
    expect(tools.map(tool => tool.name).sort()).toEqual(
      [
        ...exposures.map(exposure => exposure.mcp.name),
        'get_akoste_guide',
        'show_my_todo',
        'search_places',
        'search_flexible_dates',
        'show_comparison',
        'get_pricing_advice',
        'plan_trip',
        'what_to_do_now',
        'show_things_to_do_today',
        'get_assistant_journal',
      ].sort(),
    );

    const result = await client.callTool({ name: 'search_accommodations', arguments: { city } });
    expect(result.isError).toBeFalsy();
    const rest = await request('GET', `/listings?city=${encodeURIComponent(city)}`);
    expect(structured(result)).toEqual({ order: rest.headers.get('x-order'), listings: await rest.json() });
    await close();
  });

  it('refuses a signed-in tool to an anonymous request with the structured refusal that names the resource metadata', async () => {
    const { client, close } = await connect();
    const result = await client.callTool({
      name: 'create_booking_quote',
      arguments: { listingId, checkIn: '2027-06-01', checkOut: '2027-06-04', guests: 2 },
    });
    expect(result.isError).toBe(true);
    expect(refusal(result)).toEqual({
      error: 'AuthenticationRequired',
      message: expect.any(String),
      status: 401,
      resource_metadata: 'https://api.akoste.example/.well-known/oauth-protected-resource/mcp',
    });
    // The challenge a client opens its sign-in on (ADR 113): the metadata, the scopes the tool wants, a sentence.
    expect(result._meta).toEqual({
      'mcp/www_authenticate': [
        `Bearer resource_metadata="https://api.akoste.example/.well-known/oauth-protected-resource/mcp", error="insufficient_scope", error_description="Sign in to Akoste to continue", scope="booking:write"`,
      ],
    });
    await close();
  });

  it('serves the token a plugin directory verifies the host with, as plain text, at its well-known path (ADR 113)', async () => {
    const response = await fetch(`${app.address}/.well-known/openai-apps-challenge`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/^text\/plain/);
    expect(await response.text()).toBe('the-token-the-directory-handed-at-submission');
  });

  it('answers a token that proves nothing with 401 at the HTTP layer, challenged, and never serves it as anonymous', async () => {
    const response = await rpc({ authorization: 'Bearer not-a-token-anyone-signed' });
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="https://api.akoste.example/.well-known/oauth-protected-resource/mcp", error="invalid_token"`,
    );
    expect(await response.json()).toMatchObject({ error: 'InvalidToken' });

    // A subject nobody answers to proves nothing either.
    const ghost = await rpc({ authorization: 'Bearer delegated:auth0|ghost:http-ghost@example.com' });
    expect(ghost.status).toBe(401);
  });

  it('serves an agent’s token as the account its subject is linked to, held to the scopes and noted on the delegation', async () => {
    const email = `http-traveller-${Date.now()}@example.com`;
    const traveller = await account(email, ['traveller'], { verified: true });
    const reader = `delegated:auth0|reader:${email}:assistant-r:openid,booking:read`;
    const writer = `delegated:auth0|reader:${email}:assistant-w:booking:read,booking:write`;

    const limited = await connect({ authorization: `Bearer ${reader}` });
    // The catalogue it lists is the tools its scopes let it call (ADR 207): reading, and what anyone may call.
    const listedByReader = (await limited.client.listTools()).tools.map(tool => tool.name);
    expect(listedByReader).toEqual(
      expect.arrayContaining(['get_my_bookings', 'get_exchange_rates', 'get_akoste_guide']),
    );
    expect(listedByReader).not.toContain('create_booking_quote');
    expect(listedByReader).not.toContain('request_approval');
    expect(listedByReader).not.toContain('publish_listing');
    // A tool it does not list is still answered: refused by the scope it lacks, with the step-up.
    const refused = await limited.client.callTool({
      name: 'create_booking_quote',
      arguments: { listingId, checkIn: '2027-06-01', checkOut: '2027-06-04', guests: 2 },
    });
    expect(refusal(refused)).toMatchObject({ error: 'InsufficientScope', status: 403, scope: 'booking:write' });
    // The step-up a client opens on the same challenge, for the scope wanted and no other (ADR 113).
    expect((refused._meta as { 'mcp/www_authenticate': string[] })['mcp/www_authenticate'][0]).toMatch(
      /^Bearer resource_metadata=".*", error="insufficient_scope", error_description=".*", scope="booking:write"$/,
    );
    // A call refused for want of a scope is not noted; a public tool needs none, and that call is.
    expect((await limited.client.callTool({ name: 'get_exchange_rates', arguments: {} })).isError).toBeFalsy();
    await limited.close();

    const allowed = await connect({ authorization: `Bearer ${writer}`, 'x-trace-id': 'trace-from-the-client' });
    // booking:write lists the tools that write a booking, and request_approval, which can ask for BookStay's approval;
    // a host's tools stay out, and anonymous sessions still list the whole catalogue.
    const listedByWriter = (await allowed.client.listTools()).tools.map(tool => tool.name);
    expect(listedByWriter).toEqual(
      expect.arrayContaining(['create_booking_quote', 'request_approval', 'get_my_bookings']),
    );
    expect(listedByWriter).not.toContain('publish_listing');
    const anonymous = await connect({});
    expect((await anonymous.client.listTools()).tools.length).toBeGreaterThan(listedByWriter.length);
    expect((await anonymous.client.listTools()).tools.map(tool => tool.name)).toContain('publish_listing');
    await anonymous.close();
    const quoted = await allowed.client.callTool({
      name: 'create_booking_quote',
      arguments: { listingId, checkIn: '2027-06-01', checkOut: '2027-06-04', guests: 2 },
    });
    expect(quoted.isError).toBeFalsy();
    const quote = structured(quoted) as { id: string };
    expect(await (await request('GET', `/quotes/${quote.id}`, undefined, traveller.token)).json()).toEqual(quote);
    await allowed.close();

    const agents = (await (await request('GET', '/accounts/me/agents', undefined, traveller.token)).json()) as {
      clientId: string;
      scopes: string[];
      status: string;
    }[];
    expect(agents.map(agent => agent.clientId).sort()).toEqual(['assistant-r', 'assistant-w']);
    expect(agents.find(agent => agent.clientId === 'assistant-w')).toMatchObject({
      scopes: ['booking:read', 'booking:write'],
      status: 'granted',
    });
  });

  it('lists a view’s second tool only to a client that renders views, or that has not said (ADR 217)', async () => {
    const email = `http-views-${Date.now()}@example.com`;
    await account(email, ['traveller'], { verified: true });
    const token = (client: string) => `delegated:auth0|views:${email}:${client}:booking:read,booking:write`;
    const listed = async (client: Client) => (await client.listTools()).tools.map(tool => tool.name);

    // A client that never initialised is not known: it lists every tool its scopes allow, show_ tools included.
    const unknown = (await (await rpc({ authorization: `Bearer ${token('views-unknown')}` })).json()) as {
      result: { tools: { name: string }[] };
    };
    expect(unknown.result.tools.map(tool => tool.name)).toContain('show_search_results');

    // A client that says nothing of the views at initialisation is served the tools that read, without their views' twins;
    // the views that read nothing else stay, and a twin is still answered when called.
    const text = await connect({ authorization: `Bearer ${token('views-text')}` });
    const byText = await listed(text.client);
    expect(byText).toEqual(expect.arrayContaining(['search_accommodations', 'get_quote', 'show_comparison']));
    expect(byText).not.toContain('show_search_results');
    expect(byText).not.toContain('show_quote');
    const answered = await text.client.callTool({ name: 'show_search_results', arguments: { city: 'Lyon' } });
    expect(answered.isError).toBeFalsy();
    await text.close();

    // A client that declares the views' extension lists them.
    const transport = new StreamableHTTPClientTransport(endpoint, {
      requestInit: { headers: { authorization: `Bearer ${token('views-ui')}` } },
    });
    const viewer = new Client(
      { name: 'akoste-views-suite', version: 'test' },
      { capabilities: { extensions: { [UI_EXTENSION]: { mimeTypes: ['text/html;profile=mcp-app'] } } } },
    );
    await viewer.connect(transport);
    expect(await listed(viewer)).toEqual(expect.arrayContaining(['show_search_results', 'show_quote']));
    await viewer.close();
  });

  it('refuses a client the account revoked at the HTTP layer, by name, before any JSON-RPC is read', async () => {
    const email = `http-revoked-${Date.now()}@example.com`;
    const traveller = await account(email, ['traveller'], { verified: true });
    const token = `delegated:auth0|revoked-${Date.now()}:${email}:assistant-x:booking:read`;
    const rates = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_exchange_rates', arguments: {} },
    };
    const served = await rpc({ authorization: `Bearer ${token}` }, rates);
    expect(served.status).toBe(200);
    expect(((await served.json()) as { result: { isError?: boolean } }).result.isError).toBeFalsy();

    const [agent] = (await (await request('GET', '/accounts/me/agents', undefined, traveller.token)).json()) as {
      id: string;
    }[];
    await command('POST', `/accounts/me/agents/${agent.id}/revoke`, undefined, traveller.token);

    const refused = await rpc({ authorization: `Bearer ${token}` });
    expect(refused.status).toBe(401);
    expect(await refused.json()).toMatchObject({ error: 'AccessRevoked' });
    expect(refused.headers.get('www-authenticate')).toContain('resource_metadata=');
  });

  it('holds the Origin to the allowed origins, and opens no stream: GET and DELETE answer 405', async () => {
    expect((await rpc({ origin: 'https://evil.example' })).status).toBe(403);
    expect((await rpc({ origin: WEB_ORIGIN })).status).toBe(200);

    const get = await fetch(endpoint, { headers: { accept: 'text/event-stream' } });
    expect(get.status).toBe(405);
    expect(get.headers.get('allow')).toBe('POST');
    expect((await fetch(endpoint, { method: 'DELETE' })).status).toBe(405);
  });
});
