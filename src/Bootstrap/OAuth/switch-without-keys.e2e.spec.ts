import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * The switch of ADR 137's second step, held to the keys: `MCP_AUTHORIZATION_SERVER=openstay` names Port Ouvert's issuer
 * only when its server runs. Without `OAUTH_SIGNING_KEYS` it does not start, and the protected resource metadata keeps
 * naming the tenant, so an assistant is never sent to an issuer that does not answer.
 */
const RESOURCE = 'https://api.openstay.example/mcp';

let app: FastifyApplication;
beforeAll(async () => {
  app = await createApplication({
    delegatedTokens: { verify: async () => null },
    authorizationServerDomain: 'tenant.example.auth0.com',
    mcpResource: RESOURCE,
    oauthIssuer: 'https://api.openstay.example',
    oauthSigningKeys: '',
    mcpAuthorizationServer: 'openstay',
  });
  await app.start(0);
});
afterAll(() => app.stop());

describe('the switch to Port Ouvert as the authorization server, without its keys (ADR 137)', () => {
  it('keeps naming the tenant, and serves no authorization server', async () => {
    const resource = (await (await fetch(`${app.address}/.well-known/oauth-protected-resource/mcp`)).json()) as {
      authorization_servers: string[];
    };
    expect(resource.authorization_servers).toEqual(['https://tenant.example.auth0.com/']);
    expect((await fetch(`${app.address}/.well-known/oauth-authorization-server`)).status).toBe(404);
    expect((await fetch(`${app.address}/oauth/jwks`)).status).toBe(404);
  });
});
