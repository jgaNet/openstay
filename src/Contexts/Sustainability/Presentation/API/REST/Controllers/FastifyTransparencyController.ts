import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { SetRunningCostsCommandEvent } from '@Contexts/Sustainability/Application/Commands/SetRunningCosts/SetRunningCostsCommandEvent';
import { GetTransparencyQueryHandler } from '@Contexts/Sustainability/Application/Queries/GetTransparency/GetTransparencyQueryHandler';

/** The transparency figures over HTTP (feature 82): an administrator enters a month's running costs, and anyone reads a month's figures. */
export class FastifyTransparencyController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Answered at once, as the running costs are entered or refused: 200 with the month and its amount, 403 to anyone who is not an administrator. */
  async set(req: FastifyRequest<{ Params: { month: string }; Body: { amount: number } }>, reply: FastifyReply) {
    return reply.awaitCommand(
      SetRunningCostsCommandEvent.set({
        month: req.params.month,
        amount: req.body.amount,
      }),
    );
  }

  /** A month's figures; a month that is not YYYY-MM is refused with 400, and there is no default month. */
  async get(req: FastifyRequest<{ Querystring: { month: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetTransparencyQueryHandler)
      .handle({ month: req.query.month }, req.executionContext);
    if (result.isFailure()) return reply.code(400).send({ error: result.error.type, message: result.error.message });
    return result.data;
  }
}
