import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { CommandEvent, NotFoundException } from '@Architecture/Domain';

import { BlockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandEvent';
import { UnblockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandEvent';
import { GetCalendarQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendar/GetCalendarQueryHandler';

type IdParams = { Params: { id: string } };
type RangeBody = { Body: { from: string; to: string } };

/**
 * The calendar's HTTP face: a host's blocking and freeing are commands answered 202 with their operation id; the
 * calendar is a query, answered at once, and a listing its caller cannot see is not found.
 */
export class FastifyCalendarController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async block(req: FastifyRequest<IdParams & RangeBody>, reply: FastifyReply) {
    const { from, to } = req.body;
    return this.accept(reply, BlockNightsCommandEvent.set({ listingId: req.params.id, from, to }), req);
  }

  async unblock(req: FastifyRequest<IdParams & RangeBody>, reply: FastifyReply) {
    const { from, to } = req.body;
    return this.accept(reply, UnblockNightsCommandEvent.set({ listingId: req.params.id, from, to }), req);
  }

  async calendar(req: FastifyRequest<IdParams & { Querystring: { from: string; to: string } }>, reply: FastifyReply) {
    const { from, to } = req.query;
    const result = await this.#module
      .getQuery(GetCalendarQueryHandler)
      .handle({ listingId: req.params.id, from, to }, req.executionContext);

    if (result.isFailure()) {
      const code = result.error instanceof NotFoundException ? 404 : 400;
      return reply.code(code).send({ message: result.error.message });
    }
    return result.data;
  }

  private accept(reply: FastifyReply, event: CommandEvent<unknown>, req: FastifyRequest) {
    const operation = req.executionContext.eventBus.publish(event, req.executionContext);
    return reply.code(202).send({ operationId: operation.id });
  }
}
