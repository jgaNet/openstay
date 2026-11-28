import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { GetMyEarningsQueryHandler } from '@Contexts/Payments/Application/Queries/GetMyEarnings/GetMyEarningsQueryHandler';

/** The signed-in host's earnings by month over HTTP: one year, read at once (ADR 50). */
export class FastifyEarningsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async readEarnings(req: FastifyRequest<{ Querystring: { year: string; currency?: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetMyEarningsQueryHandler)
      .handle({ year: req.query.year, currency: req.query.currency }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** A caller who is not a host is 403; a year that is not four digits, or a currency that is not one of the four, is 400, with the reason. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = result.error.type === 'NotAHost' ? 403 : 400;
      return reply.code(status).send({ message: result.error.message });
    }
    return result.data;
  }
}
