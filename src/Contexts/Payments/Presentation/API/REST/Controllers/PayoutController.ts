import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { GetMyPayoutsQueryHandler } from '@Contexts/Payments/Application/Queries';

/** The payouts made to the signed-in account, read by that account alone. */
export class PayoutController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async list(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyPayoutsQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) {
      reply.code(401);
      return { message: result.error.message };
    }
    return result.data;
  }
}
