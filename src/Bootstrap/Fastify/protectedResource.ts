import { FastifyInstance } from 'fastify';

/**
 * The scopes an agent may be delegated (ADR 104), as the resource publishes them and the authorization server declares them
 * (deployments/auth0/configure-tenant.mjs carries the same list, with what each means to the person).
 */
export const DELEGATION_SCOPES = [
  'accommodation:read',
  'accommodation:write',
  'booking:read',
  'booking:write',
  'payment:read',
  'payment:write',
  'message:read',
  'message:write',
  'profile:read',
] as const;

/** What OpenStay says of itself as a resource server (ADR 103): which resource it is, and who issues its tokens. */
export interface ProtectedResource {
  /** The resource's identifier, the audience its tokens carry: `https://api.openstay.example/mcp`. */
  resource: string;
  /** The authorization servers' issuers, `https://<tenant>/`. */
  authorizationServers: string[];
}

/** The well-known path of the document for every resource of this server. */
export const PROTECTED_RESOURCE_PATH = '/.well-known/oauth-protected-resource';

/** The paths the document is served at: the root one, and the one the resource's own path names (RFC 9728, section 3). */
export function protectedResourcePaths(resource: string): string[] {
  const path = new URL(resource).pathname.replace(/\/$/, '');
  return path && path !== '/'
    ? [PROTECTED_RESOURCE_PATH, `${PROTECTED_RESOURCE_PATH}${path}`]
    : [PROTECTED_RESOURCE_PATH];
}

/** The document itself (RFC 9728): the resource, its authorization servers, the scopes it understands, how a token is sent. */
export function protectedResourceMetadata({ resource, authorizationServers }: ProtectedResource) {
  return {
    resource,
    authorization_servers: authorizationServers,
    scopes_supported: [...DELEGATION_SCOPES],
    bearer_methods_supported: ['header'],
  };
}

/** The `WWW-Authenticate` a 401 carries, so that a client with no token learns where the document is (RFC 9728, section 5). */
export function wwwAuthenticate(metadataUrl: string): string {
  return `Bearer resource_metadata="${metadataUrl}"`;
}

/** Serves the document at its well-known paths, outside the API's prefix: it is the server's own, not a context's. */
export function serveProtectedResource(fastify: FastifyInstance, protectedResource: ProtectedResource): void {
  const document = protectedResourceMetadata(protectedResource);
  for (const path of protectedResourcePaths(protectedResource.resource)) {
    fastify.get(path, async () => document);
  }
}
