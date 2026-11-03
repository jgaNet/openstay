import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';

/** A refused request whose answer is known: the HTTP status and a message for the caller. */
export class Refusal extends Error {
  constructor(
    readonly statusCode: 400 | 401 | 403 | 404 | 409 | 422 | 503,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Answers an error thrown by a route: a `Refusal` with its own status, a Fastify error (such as a body
 * missing a field, a 400) with its status, and anything else as a 500 that tells the caller nothing.
 */
export function answerErrors(error: Error, request: FastifyRequest, reply: FastifyReply) {
  if (error instanceof Refusal) {
    return reply.code(error.statusCode).send({ message: error.message });
  }
  const statusCode = (error as FastifyError).statusCode ?? 500;
  if (statusCode >= 500) {
    request.log.error(error);
    return reply.code(500).send({ message: 'something went wrong' });
  }
  return reply.code(statusCode).send({ message: error.message });
}
