import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { GetFlagsQueryHandler } from '@Contexts/Moderation/Application/Queries/GetFlags/GetFlagsQueryHandler';

/** The flags of suspicious accounts over HTTP, for the administrators only (feature 68). */
export class FastifyFlagsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Every flag, the newest first. */
  async listFlags(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetFlagsQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) {
      return reply.code(result.error.type === 'NotAnAdministrator' ? 403 : 400).send({ message: result.error.message });
    }
    return result.data;
  }
}
