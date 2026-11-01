import type { FastifyInstance } from 'fastify';

/** A refusal the caller can read: the status it answers with and why. */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

/** Answers every refusal as `{ error }` with its status. Unexpected failures answer `500`. */
export function useErrorHandler(server: FastifyInstance): void {
  server.setErrorHandler((caught, _request, reply) => {
    const error = caught as Error & { statusCode?: number };
    const status = error.statusCode;
    if (status !== undefined && status >= 400 && status < 500) {
      return reply.code(status).send({ error: error.message });
    }
    reply.log.error(error);
    return reply.code(500).send({ error: 'internal error' });
  });
}
