import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { SetRatesCommandEvent } from '@Contexts/Pricing/Application/Commands/SetRates/SetRatesCommandEvent';
import { GetRatesQueryHandler } from '@Contexts/Pricing/Application/Queries/GetRates/GetRatesQueryHandler';

/** The exchange rates over HTTP (feature 88): an administrator sets them and anyone reads them. */
export class FastifyRatesController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Answered at once, as the rates are set or refused: 200 with the rates, 403 to anyone who is not an administrator, 422 to a rate that is not one. */
  async set(req: FastifyRequest<{ Body: { base: string; rates: Record<string, number> } }>, reply: FastifyReply) {
    return reply.awaitCommand(SetRatesCommandEvent.set({ base: req.body.base, rates: req.body.rates }));
  }

  /** The exchange rates; anyone may read them. */
  async get(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetRatesQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return reply.code(422).send({ error: result.error.type, message: result.error.message });
    return result.data;
  }
}
