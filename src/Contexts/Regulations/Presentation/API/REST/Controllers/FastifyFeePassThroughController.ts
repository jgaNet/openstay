import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { SetFeePassThroughCommandEvent } from '@Contexts/Regulations/Application/Commands/SetFeePassThrough/SetFeePassThroughCommandEvent';
import { GetFeePassThroughQueryHandler } from '@Contexts/Regulations/Application/Queries/GetFeePassThrough/GetFeePassThroughQueryHandler';

/** The countries a card fee is passed on in, over HTTP (feature 90): an administrator sets them and reads them. */
export class FastifyFeePassThroughController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Answered at once, as the list is set or refused: 200 with the list, 401 to nobody, 403 to anyone who is not an administrator, 422 to a country not listed. */
  async setFeePassThrough(req: FastifyRequest<{ Body: { countries: string[] } }>, reply: FastifyReply) {
    return reply.awaitCommand(SetFeePassThroughCommandEvent.set({ countries: req.body.countries }));
  }

  /** The countries now, `[]` until set; only an administrator reads them. */
  async getFeePassThrough(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetFeePassThroughQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) {
      const status = result.error.type === 'NotAllowed' ? 403 : 422;
      return reply.code(status).send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }
}
