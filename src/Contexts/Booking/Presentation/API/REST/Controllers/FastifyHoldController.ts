import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { HoldNightsCommandEvent } from '@Contexts/Booking/Application/Commands/HoldNights/HoldNightsCommandEvent';
import { ReleaseHoldCommandEvent } from '@Contexts/Booking/Application/Commands/ReleaseHold/ReleaseHoldCommandEvent';
import { GetMyHoldsQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyHolds/GetMyHoldsQueryHandler';

type HoldBody = { listingId: string; checkIn: string; checkOut: string; guests: number };

export class FastifyHoldController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; the hold's id is the operation's result. A caller nobody signed in is a 401. */
  async hold(req: FastifyRequest<{ Body: HoldBody }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(HoldNightsCommandEvent.set(req.body), req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Accepted at once: whether the caller holds it, and whether it still runs, the domain decides when the operation runs. */
  async release(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const operation = req.executionContext.eventBus.publish(
      ReleaseHoldCommandEvent.set({ holdId: req.params.id }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  async myHolds(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyHoldsQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) return reply.code(401).send({ message: result.error.message });
    return result.data;
  }
}
