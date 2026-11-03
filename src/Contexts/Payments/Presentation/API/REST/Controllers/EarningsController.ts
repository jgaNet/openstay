import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { NotAllowedException } from '@Architecture/Domain';

import { GetMyEarningsQuery, GetMyEarningsQueryHandler } from '@Contexts/Payments/Application/Queries';

/** The earnings of the signed-in account, read by that account alone: a refusal is a 401 when no one is signed in, and a 400 when the year is not one. */
export class EarningsController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async byMonth(req: FastifyRequest<{ Querystring: GetMyEarningsQuery }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetMyEarningsQueryHandler)
      .handle({ year: req.query.year }, req.executionContext);
    if (result.isFailure()) {
      reply.code(result.error instanceof NotAllowedException ? 401 : 400);
      return { message: result.error.message };
    }
    return result.data;
  }
}
