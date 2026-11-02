import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { NotAllowedException } from '@Architecture/Domain';

import { GetMyStatementQuery, GetMyStatementQueryHandler } from '@Contexts/Payments/Application/Queries';

/** The statement of the signed-in account's bookings, read by that account alone: a refusal is a 401 when no one is signed in, and a 400 when the range is not one. */
export class StatementController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async show(req: FastifyRequest<{ Querystring: GetMyStatementQuery }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetMyStatementQueryHandler)
      .handle({ from: req.query.from, to: req.query.to }, req.executionContext);
    if (result.isFailure()) {
      reply.code(result.error instanceof NotAllowedException ? 401 : 400);
      return { message: result.error.message };
    }
    return result.data;
  }
}
