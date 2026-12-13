import { FastifyInstance } from 'fastify';

/**
 * The well-known path at which a plugin directory verifies that Port Ouvert owns the host its MCP endpoint is on (ADR 113):
 * the directory hands a token once, at submission, and reads it back here, as plain text and nothing else.
 */
export const OPENAI_APPS_CHALLENGE_PATH = '/.well-known/openai-apps-challenge';

/** Serves the token when there is one (`OPENAI_APPS_CHALLENGE`); without one, the path is not served and answers 404. */
export function serveOpenAiAppsChallenge(fastify: FastifyInstance, token: string | undefined): void {
  if (!token) return;
  fastify.get(OPENAI_APPS_CHALLENGE_PATH, async (_, reply) => reply.type('text/plain; charset=utf-8').send(token));
}
