import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { GetMyStatementQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyStatement/GetMyStatementQueryHandler';

type RangeQuery = { from: string; to: string; currency?: string };

/** The signed-in host's statement over HTTP: a range of days, read at once (ADR 39). */
export class FastifyStatementController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async readStatement(req: FastifyRequest<{ Querystring: RangeQuery }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetMyStatementQueryHandler)
      .handle({ from: req.query.from, to: req.query.to, currency: req.query.currency }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** A caller who is not a host is 403; a range that makes no sense, or a currency that is not one of the four, is 400, with the reason. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = result.error.type === 'NotAHost' ? 403 : 400;
      return reply.code(status).send({ message: result.error.message });
    }
    return result.data;
  }
}
