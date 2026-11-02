import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { NotAllowedException } from '@Architecture/Domain';

import {
  GetTouristTaxCollectedQuery,
  GetTouristTaxCollectedQueryHandler,
} from '@Contexts/Payments/Application/Queries';

/** The tourist tax the signed-in host collected, read by that host alone: a refusal is a 401 when no one is signed in, and a 400 when the month is not one. */
export class TouristTaxController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async collected(req: FastifyRequest<{ Querystring: GetTouristTaxCollectedQuery }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetTouristTaxCollectedQueryHandler)
      .handle({ month: req.query.month }, req.executionContext);
    if (result.isFailure()) {
      reply.code(result.error instanceof NotAllowedException ? 401 : 400);
      return { message: result.error.message };
    }
    return result.data;
  }
}
