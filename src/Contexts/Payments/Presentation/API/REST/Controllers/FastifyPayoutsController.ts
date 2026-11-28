import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { GetMyPayoutsQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyPayouts/GetMyPayoutsQueryHandler';

/** The signed-in host's payouts over HTTP: read at once, the most recent first (ADR 37). */
export class FastifyPayoutsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async list(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyPayoutsQueryHandler).handle(undefined, req.executionContext);
    return this.#answer(result, reply);
  }

  /** A caller who is not a host is 403: only a host is paid, and only a host lists the payouts. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = result.error.type === 'NotAHost' ? 403 : 400;
      return reply.code(status).send({ message: result.error.message });
    }
    return result.data;
  }
}
