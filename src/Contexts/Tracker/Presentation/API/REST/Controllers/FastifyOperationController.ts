import { FastifyReply, FastifyRequest } from 'fastify';

import { Exception, NotAllowedException, NotFoundException } from '@Architecture/Domain';
import { Module } from '@Architecture/Application';

import { GetOperationQueryHandler, GetOperationsQueryHandler } from '@Contexts/Tracker/Application/Queries';

/** Read-only: the Tracker has no commands. Same shape as FastifyNoteController. */
export class FastifyOperationController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async getOperations(req: FastifyRequest<{ Querystring: { traceId?: string } }>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetOperationsQueryHandler).handle(req.query, req.executionContext);

    return result.isFailure() ? this.refuse(req, reply, result.error) : result.data;
  }

  async getOperation(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetOperationQueryHandler).handle(req.params, req.executionContext);

    return result.isFailure() ? this.refuse(req, reply, result.error) : result.data;
  }

  /** Anonymous and refused: 401, asking for a sign-in. Signed in and refused: 403. */
  private refuse(req: FastifyRequest, reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(req.auth.subjectId ? 403 : 401);
    else if (error instanceof NotFoundException) reply.code(404);
    else reply.code(400);

    return { message: error.message };
  }
}
