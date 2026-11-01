import { FastifyReply, FastifyRequest } from 'fastify';

/** A refusal: thrown anywhere in a handler, answered with its status and message. */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string) => new HttpError(400, message);
export const unauthorized = (message = 'not signed in') => new HttpError(401, message);
export const forbidden = (message: string) => new HttpError(403, message);
export const notFound = (message = 'not found') => new HttpError(404, message);
export const conflict = (message: string) => new HttpError(409, message);
export const unprocessable = (message: string) => new HttpError(422, message);

/** The request body as an object, or a 400. */
export function bodyOf(request: FastifyRequest): Record<string, unknown> {
  const body = request.body;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw badRequest('the body must be a JSON object');
  }
  return body as Record<string, unknown>;
}

/** A required string field, or a 400. */
export function stringField(body: Record<string, unknown>, name: string): string {
  const value = body[name];
  if (value === undefined || value === null) throw badRequest(`${name} is required`);
  if (typeof value !== 'string') throw badRequest(`${name} must be a string`);
  return value;
}

/** A required number field, or a 400. */
export function numberField(body: Record<string, unknown>, name: string): number {
  const value = body[name];
  if (value === undefined || value === null) throw badRequest(`${name} is required`);
  if (typeof value !== 'number') throw badRequest(`${name} must be a number`);
  return value;
}

/** A required array-of-strings field, or a 400. */
export function stringArrayField(body: Record<string, unknown>, name: string): string[] {
  const value = body[name];
  if (value === undefined || value === null) throw badRequest(`${name} is required`);
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    throw badRequest(`${name} must be an array of strings`);
  }
  return value as string[];
}

export function replyWithError(error: unknown, _request: FastifyRequest, reply: FastifyReply) {
  if (error instanceof HttpError) {
    return reply.status(error.statusCode).send({ error: error.message });
  }
  const status = (error as { statusCode?: number }).statusCode;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return reply.status(status).send({ error: (error as Error).message });
  }
  reply.log.error(error);
  return reply.status(500).send({ error: 'internal error' });
}
