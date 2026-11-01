import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { NotAllowedException, NotFoundException } from '@Architecture/Domain';

import { BlockNightsInListingsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNightsInListings/BlockNightsInListingsCommandEvent';
import { GetHostBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetHostBookings/GetHostBookingsQueryHandler';
import { GetHostOccupancyQueryHandler } from '@Contexts/Booking/Application/Queries/GetHostOccupancy/GetHostOccupancyQueryHandler';

type RangeQuery = { Querystring: { from: string; to: string } };

/**
 * A host's dashboard over HTTP (ADR 25): the bookings of all their listings and each listing's occupancy, both queries answered
 * at once, to a signed-in host only.
 */
export class FastifyHostController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async bookings(req: FastifyRequest<RangeQuery>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetHostBookingsQueryHandler).handle(req.query, req.executionContext);
    return this.answer(reply, result);
  }

  async occupancy(req: FastifyRequest<RangeQuery>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetHostOccupancyQueryHandler).handle(req.query, req.executionContext);
    return this.answer(reply, result);
  }

  async blockInListings(
    req: FastifyRequest<{ Body: { listingIds: string[]; from: string; to: string } }>,
    reply: FastifyReply,
  ) {
    const { listingIds, from, to } = req.body;
    const operation = req.executionContext.eventBus.publish(
      BlockNightsInListingsCommandEvent.set({ listingIds, from, to }),
      req.executionContext,
    );
    return reply.code(202).send({ operationId: operation.id });
  }

  private answer<T>(reply: FastifyReply, result: { isFailure(): boolean; data?: T; error?: unknown }) {
    if (result.isFailure()) {
      const error = result.error as { message: string };
      const code =
        result.error instanceof NotAllowedException ? 401 : result.error instanceof NotFoundException ? 404 : 400;
      return reply.code(code).send({ message: error.message });
    }
    return result.data;
  }
}
