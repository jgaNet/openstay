import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The delegations over HTTP (ADR 104): the account sees which clients act for it and revokes one; from then on every call of
 * the pair is refused by name, however valid the token, and the authorization server is asked to forget the grant, best
 * effort; an agent's token is not served by the API itself (phase 5), by name. The authorization server is stood in for:
 * the tokens `delegated:<subject>:<email>[:<client>]` are the ones it "signed", for the client named (assistant-1 otherwise).
 */
const ISSUER = 'https://tenant.example.auth0.com/';
const RESOURCE = 'https://api.openstay.example/mcp';

const authorizationServer = {
  async verify(token: string) {
    const [kind, subject, email, client] = token.split(':');
    if (kind !== 'delegated' || !subject) return null;
    return {
      issuer: ISSUER,
      subject,
      email: email || null,
      emailVerified: true,
      clientId: client || 'assistant-1',
      scopes: ['openid', 'booking:read'],
      expiresAt: new Date(Date.now() + 3600_000),
      tokenId: null,
    };
  },
};

/** Records what the provider is asked to forget, and fails once when told to. */
const forgotten: { issuer: string; subject: string; clientId: string }[] = [];
let providerFails = false;
const providerGrants = {
  async revoke(issuer: string, subject: string, clientId: string) {
    if (providerFails) throw new Error('the provider is down');
    forgotten.push({ issuer, subject, clientId });
  },
};

const codes: string[] = [];
const queuedCodes = { propose: () => codes.shift() ?? '000000' };

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication({
    emailVerificationCodes: queuedCodes,
    delegatedTokens: authorizationServer,
    authorizationServerDomain: 'tenant.example.auth0.com',
    mcpResource: RESOURCE,
    providerGrants,
  });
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

async function settled(
  operationId: string,
  token?: string,
): Promise<{ status: string; error?: string; result?: unknown }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; error?: string; result?: unknown };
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

/** An account signed up, signed in and verified: what a person did on Port Ouvert before an assistant calls. */
async function account(email: string): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  codes.push('424242');
  expect((await command('POST', '/accounts/me/email/verify-request', {}, token)).status).toBe('SUCCESS');
  expect((await command('POST', '/accounts/me/email/verify', { code: '424242' }, token)).status).toBe('SUCCESS');
  return { token, id: me.id };
}

type Agent = { id: string; clientId: string; clientName: string | null; scopes: string[]; status: string };
const agentsOf = async (token: string): Promise<Agent[]> =>
  (await (await request('GET', '/accounts/me/agents', undefined, token)).json()) as Agent[];

describe('Accounts and the agents that act for them: POST /v1/accounts/me/agents, GET /v1/accounts/me/agents, POST /v1/accounts/me/agents/{id}/revoke', () => {
  it('the account registers a client that acts for it, sees it with the delegation scopes alone, and a second call notes it once', async () => {
    const ana = await account('agents-ana@example.com');
    const call = { clientId: 'assistant-1', clientName: 'Claude', scopes: ['openid', 'booking:read'] };

    const first = await command('POST', '/accounts/me/agents', call, ana.token);
    expect(first.status).toBe('SUCCESS');
    const { id } = first.result as { id: string };

    const again = await command('POST', '/accounts/me/agents', { ...call, scopes: ['booking:write'] }, ana.token);
    expect((again.result as { id: string }).id).toBe(id);

    const agents = await agentsOf(ana.token);
    expect(agents).toHaveLength(1);
    expect(agents[0]).toMatchObject({
      id,
      clientId: 'assistant-1',
      clientName: 'Claude',
      scopes: ['booking:read', 'booking:write'],
      status: 'granted',
    });
    expect(typeof (agents[0] as unknown as { grantedAt: string }).grantedAt).toBe('string');

    expect((await request('POST', '/accounts/me/agents', { clientId: 1, scopes: [] }, ana.token)).status).toBe(400);
    expect((await request('POST', '/accounts/me/agents', call)).status).toBe(401);
    expect((await request('GET', '/accounts/me/agents')).status).toBe(401);
  });

  it('the account revokes an access once; the pair’s token is then refused by name on every call, and the provider is asked to forget', async () => {
    const bob = await account('agents-bob@example.com');
    const delegated = 'delegated:auth0|bob:agents-bob@example.com:assistant-2';
    // The API does not serve an agent, but the authentication says who the token names and links the subject (ADR 103).
    expect((await request('GET', '/accounts/me', undefined, delegated)).status).toBe(403);
    const call = { clientId: 'assistant-2', scopes: ['booking:read'] };
    const { id } = (await command('POST', '/accounts/me/agents', call, bob.token)).result as { id: string };

    const stranger = await account('agents-cat@example.com');
    const notYours = await command('POST', `/accounts/me/agents/${id}/revoke`, undefined, stranger.token);
    expect(notYours).toMatchObject({ status: 'ERROR', error: 'NotYourAgentAccess' });

    forgotten.length = 0;
    expect((await command('POST', `/accounts/me/agents/${id}/revoke`, undefined, bob.token)).status).toBe('SUCCESS');
    const twice = await command('POST', `/accounts/me/agents/${id}/revoke`, undefined, bob.token);
    expect(twice).toMatchObject({ status: 'ERROR', error: 'AgentAccessAlreadyRevoked' });
    expect((await agentsOf(bob.token))[0]).toMatchObject({ id, status: 'revoked' });

    // Refused before any route, under its name, with the challenge a 401 carries; the person's own token is untouched.
    const refused = await request('GET', '/accounts/me', undefined, delegated);
    expect(refused.status).toBe(401);
    expect(await refused.json()).toMatchObject({ error: 'AccessRevoked' });
    expect(refused.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="https://api.openstay.example/.well-known/oauth-protected-resource/mcp"`,
    );
    expect((await request('GET', '/accounts/me', undefined, bob.token)).status).toBe(200);
    const noted = await command('POST', '/accounts/me/agents', call, bob.token);
    expect(noted).toMatchObject({ status: 'ERROR', error: 'AccessRevoked' });

    // The provider was asked to forget the grant of the linked identity to that client.
    expect(forgotten).toEqual([{ issuer: ISSUER, subject: 'auth0|bob', clientId: 'assistant-2' }]);
  });

  it('a provider that fails changes nothing: the revocation stands, and Port Ouvert refuses the client all the same', async () => {
    const dan = await account('agents-dan@example.com');
    const call = { clientId: 'assistant-3', scopes: ['booking:read'] };
    const { id } = (await command('POST', '/accounts/me/agents', call, dan.token)).result as { id: string };

    providerFails = true;
    try {
      expect((await command('POST', `/accounts/me/agents/${id}/revoke`, undefined, dan.token)).status).toBe('SUCCESS');
    } finally {
      providerFails = false;
    }
    expect((await agentsOf(dan.token))[0]).toMatchObject({ id, status: 'revoked' });
    const noted = await command('POST', '/accounts/me/agents', call, dan.token);
    expect(noted).toMatchObject({ status: 'ERROR', error: 'AccessRevoked' });

    const unknown = await command('POST', '/accounts/me/agents/nope/revoke', undefined, dan.token);
    expect(unknown).toMatchObject({ status: 'ERROR', error: 'NotFound' });
  });

  it('publishes the scopes an agent may be delegated in the resource metadata', async () => {
    const metadata = (await (await fetch(`${app.address}/.well-known/oauth-protected-resource`)).json()) as {
      scopes_supported: string[];
    };
    expect(metadata.scopes_supported).toEqual([
      'accommodation:read',
      'accommodation:write',
      'booking:read',
      'booking:write',
      'payment:read',
      'payment:write',
      'message:read',
      'message:write',
      'profile:read',
      'profile:write',
      'moderation:read',
      'moderation:write',
    ]);
  });
});
