import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { CommandEvent, NotAllowedException, NotFoundException } from '@Architecture/Domain';

import { HoldNightsCommandEvent } from '@Contexts/Booking/Application/Commands/HoldNights/HoldNightsCommandEvent';
import { ReleaseHoldCommandEvent } from '@Contexts/Booking/Application/Commands/ReleaseHold/ReleaseHoldCommandEvent';
import { GetMyHoldsQueryHandler } from '@Contexts/Booking/Application/Queries/GetMyHolds/GetMyHoldsQueryHandler';

type IdParams = { Params: { id: string } };
type HoldBody = { Body: { listingId: string; checkIn: string; checkOut: string; guests: number } };

/**
 * The holds' HTTP face: holding nights is a command answered 202 with its operation id (the hold's id is its result); releasing is a
 * command too; the traveller's running holds are a query, answered at once (ADR 24).
 */
export class FastifyHoldController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async holdNights(req: FastifyRequest<HoldBody>, reply: FastifyReply) {
    const { listingId, checkIn, checkOut, guests } = req.body;
    return this.accept(reply, HoldNightsCommandEvent.set({ listingId, checkIn, checkOut, guests }), req);
  }

  /** The traveller gives the hold up: a command answered 202, and its nights are free at once (ADR 24). */
  async releaseHold(req: FastifyRequest<IdParams>, reply: FastifyReply) {
    return this.accept(reply, ReleaseHoldCommandEvent.set({ holdId: req.params.id }), req);
  }

  async listMyHolds(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyHoldsQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) {
      const code =
        result.error instanceof NotAllowedException ? 401 : result.error instanceof NotFoundException ? 404 : 400;
      return reply.code(code).send({ message: (result.error as { message: string }).message });
    }
    return result.data;
  }

  private accept(reply: FastifyReply, event: CommandEvent<unknown>, req: FastifyRequest) {
    const operation = req.executionContext.eventBus.publish(event, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }
}
