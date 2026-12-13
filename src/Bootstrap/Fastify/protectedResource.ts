import { FastifyInstance } from 'fastify';

import { DELEGATION_SCOPES } from '@Contexts/Accounts/Domain/AgentAccess/Scopes';

/** What Port Ouvert says of itself as a resource server (ADR 103): which resource it is, and who issues its tokens. */
export interface ProtectedResource {
  /** The resource's identifier, the audience its tokens carry: `https://api.openstay.example/mcp`. */
  resource: string;
  /** The authorization servers' issuers: the tenant's, `https://<tenant>/` (ADR 103), or Port Ouvert's own (ADR 137). */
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

/**
 * The document's URL, as a 401 names it: from the resource Port Ouvert is configured as, never from the request, whose
 * scheme behind the ingress is the proxy's `http` (RFC 9728, section 3.1: the well-known path before the resource's own).
 */
export function protectedResourceMetadataUrl(resource: string): string {
  const url = new URL(resource);
  const path = url.pathname.replace(/\/$/, '');
  return `${url.origin}${PROTECTED_RESOURCE_PATH}${path === '/' ? '' : path}`;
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
  // Made at each request: Port Ouvert's own issuer may be known only once the server listens (ADR 137).
  for (const path of protectedResourcePaths(protectedResource.resource)) {
    fastify.get(path, async () => protectedResourceMetadata(protectedResource));
  }
}
