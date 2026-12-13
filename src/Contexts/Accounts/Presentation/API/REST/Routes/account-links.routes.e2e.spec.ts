import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Port Ouvert as a resource server, over HTTP (ADR 103): a token the authorization server issued names the account its subject
 * is linked to, linked the first time it is seen on an email both sides verified (the API itself declines to serve an agent's
 * token, by name, until phase 5: ADR 104, ADR 105; the MCP channel is where it acts); a subject nobody answers to stays anonymous
 * and learns why when it asks for the link itself; the account reads its links and removes one, after which the token proves
 * nothing; the resource metadata is served at its well-known paths and named on every 401. The authorization server is
 * stood in for: the tokens `delegated:<subject>:<email>[:unverified]` are the ones it "signed".
 */
const ISSUER = 'https://tenant.example.auth0.com/';
const RESOURCE = 'https://api.openstay.example/mcp';

/** Stands in for the authorization server, through the port the composition root takes: what its tokens prove (ADR 103). */
const authorizationServer = {
  async verify(token: string) {
    const [kind, subject, email, flag] = token.split(':');
    if (kind !== 'delegated' || !subject) return null;
    return {
      issuer: ISSUER,
      subject,
      email: email || null,
      emailVerified: flag !== 'unverified',
      clientId: 'assistant-1',
      scopes: ['booking:read'],
      expiresAt: new Date(Date.now() + 3600_000),
      tokenId: null,
    };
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

async function settled(operationId: string, token?: string): Promise<{ status: string; error?: string }> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as { status: string; error?: string };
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

/** An account signed up and signed in, its email verified when asked: what a person did on Port Ouvert before an assistant calls. */
async function account(email: string, { verified = true } = {}): Promise<{ token: string; id: string }> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles: ['traveller'] });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  const { token } = (await login.json()) as { token: string };
  const me = (await (await request('GET', '/accounts/me', undefined, token)).json()) as { id: string };
  if (verified) {
    codes.push('424242');
    expect((await command('POST', '/accounts/me/email/verify-request', {}, token)).status).toBe('SUCCESS');
    expect((await command('POST', '/accounts/me/email/verify', { code: '424242' }, token)).status).toBe('SUCCESS');
  }
  return { token, id: me.id };
}

describe('Accounts as a resource server: POST /v1/accounts/links, GET /v1/accounts/me/links, DELETE /v1/accounts/me/links/{id}', () => {
  it('a token of the authorization server names the account its subject is linked to, linked the first time it is seen', async () => {
    const ana = await account('links-ana@example.com');
    const delegated = 'delegated:auth0|ana:links-ana@example.com';

    // Who the subject is does not depend on the channel: the link is made; the API then declines to serve the agent (ADR 104).
    const me = await request('GET', '/accounts/me', undefined, delegated);
    expect(me.status).toBe(403);
    expect(await me.json()).toMatchObject({ error: 'DelegatedTokenNotAccepted' });

    const links = await request('GET', '/accounts/me/links', undefined, ana.token);
    expect(links.status).toBe(200);
    const listed = (await links.json()) as { id: string; issuer: string; subject: string; linkedAt: string }[];
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ issuer: ISSUER, subject: 'auth0|ana' });
    expect(typeof listed[0].linkedAt).toBe('string');

    // The router decodes the path before it matches a route: the prefix spelled with escapes is the API all the same, and an
    // agent's token is declined on it as on the plain one.
    for (const path of ['/%761/accounts/me', '/v%31/accounts/me', '/%76%31/accounts/me']) {
      const encoded = await fetch(`${app.address}${path}`, { headers: { authorization: `Bearer ${delegated}` } });
      expect(encoded.status).toBe(403);
      expect(await encoded.json()).toMatchObject({ error: 'DelegatedTokenNotAccepted' });
    }

    // Seen again: the same link, nothing linked twice.
    expect((await request('GET', '/accounts/me', undefined, delegated)).status).toBe(403);
    expect(
      ((await (await request('GET', '/accounts/me/links', undefined, ana.token)).json()) as unknown[]).length,
    ).toBe(1);
  });

  it('a client links its subject itself, answered the link and the account at once, and is refused by name otherwise', async () => {
    const bob = await account('links-bob@example.com');

    const linked = await request('POST', '/accounts/links', { token: 'delegated:auth0|bob:links-bob@example.com' });
    expect(linked.status).toBe(201);
    const body = (await linked.json()) as { id: string; accountId: string };
    expect(body.accountId).toBe(bob.id);
    expect(typeof body.id).toBe('string');

    const nobody = await request('POST', '/accounts/links', { token: 'delegated:auth0|zed:links-zed@example.com' });
    expect(nobody.status).toBe(401);
    expect(((await nobody.json()) as { error: string }).error).toBe('UnknownSubject');
    expect(nobody.headers.get('www-authenticate')).toContain('resource_metadata=');

    const unvouched = await request('POST', '/accounts/links', {
      token: 'delegated:auth0|bob2:links-bob@example.com:unverified',
    });
    expect(unvouched.status).toBe(401);
    expect(((await unvouched.json()) as { error: string }).error).toBe('UnknownSubject');

    await account('links-carl@example.com', { verified: false });
    const unverified = await request('POST', '/accounts/links', {
      token: 'delegated:auth0|carl:links-carl@example.com',
    });
    expect(unverified.status).toBe(403);
    expect(((await unverified.json()) as { error: string }).error).toBe('AccountEmailNotVerified');

    expect((await request('POST', '/accounts/links', { token: 42 })).status).toBe(400);
  });

  it('a subject nobody answers to stays anonymous: the route refuses with 401, naming the resource metadata', async () => {
    const refused = await request('GET', '/accounts/me', undefined, 'delegated:auth0|ghost:links-ghost@example.com');
    expect(refused.status).toBe(401);
    expect(refused.headers.get('www-authenticate')).toBe(
      `Bearer resource_metadata="https://api.openstay.example/.well-known/oauth-protected-resource/mcp"`,
    );
  });

  it('the account removes a link, once, and the token proves nothing from then on', async () => {
    const dan = await account('links-dan@example.com');
    const delegated = 'delegated:auth0|dan:links-dan@example.com';
    expect((await request('GET', '/accounts/me', undefined, delegated)).status).toBe(403);
    const [link] = (await (await request('GET', '/accounts/me/links', undefined, dan.token)).json()) as {
      id: string;
    }[];

    const stranger = await account('links-eve@example.com');
    expect((await command('DELETE', `/accounts/me/links/${link.id}`, undefined, stranger.token)).status).toBe('ERROR');

    expect((await command('DELETE', `/accounts/me/links/${link.id}`, undefined, dan.token)).status).toBe('SUCCESS');
    expect((await command('DELETE', `/accounts/me/links/${link.id}`, undefined, dan.token)).status).toBe('ERROR');
    expect((await (await request('GET', '/accounts/me/links', undefined, dan.token)).json()) as unknown[]).toEqual([]);

    // Not linked: the token names a subject nobody answers to, until the next first call links it again.
    const again = await request('GET', '/accounts/me', undefined, delegated);
    expect(again.status).toBe(403);
    const relinked = (await (await request('GET', '/accounts/me/links', undefined, dan.token)).json()) as {
      id: string;
    }[];
    expect(relinked).toHaveLength(1);
    expect(relinked[0].id).not.toBe(link.id);
  });

  it('serves the protected resource metadata at its well-known paths, outside the API', async () => {
    for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
      const response = await fetch(`${app.address}${path}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        resource: RESOURCE,
        authorization_servers: [ISSUER],
        scopes_supported: [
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
        ],
        bearer_methods_supported: ['header'],
      });
    }
  });
});
