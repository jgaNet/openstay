import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { InitializeRequest } from '@modelcontextprotocol/sdk/types.js';

import { Logger } from '@Architecture/Application';
import { ProtectedResource, protectedResourceMetadataUrl, wwwAuthenticate } from '@Bootstrap/Fastify/protectedResource';

import { Exposure } from './exposure';
import { Operation } from './operations';
import {
  McpSession,
  AkosteMcpServer,
  AkosteMcpServerOptions,
  McpCatalogue,
  McpClientViews,
  McpClientViewsStore,
} from './AkosteMcpServer';

/** The one endpoint the remote transport is served at, outside the API's prefix: it is not a REST resource (ADR 105). */
export const MCP_PATH = '/mcp';

export interface McpOverHttpOptions {
  application: AkosteMcpServerOptions['application'];
  exposures: Exposure[];
  operations: Operation[];
  logger: Logger;
  info: { name: string; title?: string; version: string };
  /** The origins a browser-based client may call from (`WEB_ORIGINS`); a request from another origin is refused (DNS rebinding). */
  webOrigins: string[];
  /** What this server is as a resource server (ADR 103), when it is one: its metadata URL is named on every refusal of a token. */
  protectedResource?: ProtectedResource;
  /** What the views need (ADR 135): the photos' origins, the only ones their frames may load images from. */
  apps?: AkosteMcpServerOptions['apps'];
  /** Akoste's one clock, for the composed tools (ADR 171). */
  clock?: AkosteMcpServerOptions['clock'];
  /** The API's public address, for an answer that hands out an address (ADR 227). */
  api?: AkosteMcpServerOptions['api'];
  /** Where the calls are counted for the administrators (ADR 172). */
  journal?: AkosteMcpServerOptions['journal'];
  /** Where what each agent client said of the views is kept, for every copy of the API (ADR 220); the process's memory without it. */
  clientViews?: McpClientViewsStore;
}

/**
 * The MCP server over Streamable HTTP, stateless (ADR 105): `POST /mcp` takes one JSON-RPC message, builds a transport and the
 * server over the application for the caller the request's token names, serves it and lets both go; nothing is kept
 * between two requests, so any instance serves any request and a client that disconnected asks again. `GET` and `DELETE`
 * answer 405: the server opens no stream of its own and keeps no session to end.
 *
 * Before the SDK sees a request: the `Origin` header is held to the allowed origins; a token that does not verify (bad
 * signature, wrong issuer or audience, expired, a subject nobody answers to) is a 401 at the HTTP layer with
 * `WWW-Authenticate: Bearer resource_metadata="…", error="invalid_token"`, never served as anonymous; a client the account
 * revoked was refused already, by name, by the authentication hook (ADR 104). An anonymous request is served the public
 * tools, and refused the others with the structured `AuthenticationRequired` that names the metadata URL. The scopes and the
 * delegation hold inside the server, as over any transport (ADR 104). The catalogue is the same one STDIO serves.
 */
export function serveMcpOverHttp(fastify: FastifyInstance, options: McpOverHttpOptions): void {
  const { application, exposures, operations, logger, info, webOrigins, protectedResource, apps, clock, api, journal } =
    options;
  // The fragments are held to the table once, at start: a catalogue that contradicts the code is never served (ADR 101). The
  // validators, the projectors and the views' HTML are built here, once (H2): a request builds only what is bound to its caller.
  const catalogue = new McpCatalogue({ exposures, operations, apps });
  // What each agent client said of the views at its last initialisation, for the requests after it (ADR 217).
  const clientViews = new McpClientViews(options.clientViews);

  const metadataUrl = (): string | undefined =>
    protectedResource ? protectedResourceMetadataUrl(protectedResource.resource) : undefined;

  fastify.post(MCP_PATH, async (request, reply) => {
    const origin = request.headers.origin;
    if (origin !== undefined && !webOrigins.includes(origin)) {
      return reply.code(403).send({ error: 'OriginNotAllowed', message: 'This origin may not call the MCP endpoint' });
    }
    if (request.headers.authorization && !request.auth.subjectId) {
      const metadata = metadataUrl();
      const challenge = metadata ? wwwAuthenticate(metadata) : 'Bearer';
      return reply
        .code(401)
        .header('www-authenticate', `${challenge}, error="invalid_token"`)
        .send({ error: 'InvalidToken', message: 'The token proves nothing: it is not one this resource accepts' });
    }

    const session: McpSession = {
      auth: request.auth.subjectId
        ? {
            subjectId: request.auth.subjectId,
            role: request.auth.role,
            // The administrator acting as the caller, when the token is an acting session's (ADR 125).
            ...(request.auth.actingAdministratorId
              ? { actingAdministratorId: request.auth.actingAdministratorId }
              : {}),
          }
        : undefined,
      agent: request.agent ? { clientId: request.agent.clientId, scopes: request.agent.scopes } : undefined,
      // The request's trace (ADR 158): the one it came with when the transport keeps it, a new one otherwise.
      traceId: request.id,
    };
    if (session.agent) await clientViews.refresh(session.agent.clientId);
    const server = new AkosteMcpServer({
      application,
      catalogue,
      logger,
      info,
      session,
      resourceMetadataUrl: metadataUrl(),
      clock,
      api,
      journal,
      clientViews,
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    // The request that initialises is the only one that says what the client is and whether it renders views (ADR 217).
    const message = request.body as { method?: string; params?: InitializeRequest['params'] } | undefined;
    if (message?.method === 'initialize' && message.params?.capabilities)
      server.introduced(message.params.capabilities, message.params.clientInfo);
    await clientViews.settled();
    reply.hijack();
    reply.raw.on('close', () => {
      void server.close().catch(error => logger.error('The MCP server did not close cleanly', error));
    });
    await transport.handleRequest(request.raw, reply.raw, request.body);
  });

  const notAllowed = async (_: FastifyRequest, reply: FastifyReply) =>
    reply.code(405).header('allow', 'POST').send({
      error: 'MethodNotAllowed',
      message: 'The MCP endpoint takes POST only: it keeps no session and opens no stream',
    });
  fastify.get(MCP_PATH, notAllowed);
  fastify.delete(MCP_PATH, notAllowed);
}
