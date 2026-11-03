import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { GetTouristTaxCollectedQueryHandler } from '@Contexts/Payments/Application/Queries/GetTouristTaxCollected/GetTouristTaxCollectedQueryHandler';

type MonthQuery = { month: string };

/** The signed-in host's tourist tax over HTTP: a month, read at once (ADR 42). */
export class FastifyTouristTaxController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async readTouristTax(req: FastifyRequest<{ Querystring: MonthQuery }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetTouristTaxCollectedQueryHandler)
      .handle({ month: req.query.month }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** A caller who is not a host is 403; a month that is not YYYY-MM is 400, with the reason the domain gave. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = result.error.type === 'NotAHost' ? 403 : 400;
      return reply.code(status).send({ message: result.error.message });
    }
    return result.data;
  }
}
