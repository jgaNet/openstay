import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { BlockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNights/BlockNightsCommandEvent';
import { SetNightRestrictionsCommandEvent } from '@Contexts/Booking/Application/Commands/SetNightRestrictions/SetNightRestrictionsCommandEvent';
import { UnblockNightsCommandEvent } from '@Contexts/Booking/Application/Commands/UnblockNights/UnblockNightsCommandEvent';
import { GetCalendarQueryHandler } from '@Contexts/Booking/Application/Queries/GetCalendar/GetCalendarQueryHandler';
import { GetNightsBookedQueryHandler } from '@Contexts/Booking/Application/Queries/GetNightsBooked/GetNightsBookedQueryHandler';

type NightRangeBody = { from: string; to: string };

export class FastifyCalendarController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once: a range that makes no sense, or a caller who is not the host, is the operation's error. */
  async block(req: FastifyRequest<{ Params: { id: string }; Body: NightRangeBody }>, reply: FastifyReply) {
    return reply.acceptCommand(BlockNightsCommandEvent.set({ listingId: req.params.id, ...req.body }));
  }

  async unblock(req: FastifyRequest<{ Params: { id: string }; Body: NightRangeBody }>, reply: FastifyReply) {
    return reply.acceptCommand(UnblockNightsCommandEvent.set({ listingId: req.params.id, ...req.body }));
  }

  /** Accepted at once: a range or a least number of nights that makes no sense, or a caller who is not the host, is the operation's error. */
  async restrict(
    req: FastifyRequest<{
      Params: { id: string };
      Body: NightRangeBody & {
        minNightsFromArrival?: number | null;
        closedToArrival?: boolean;
        closedToDeparture?: boolean;
      };
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(SetNightRestrictionsCommandEvent.set({ listingId: req.params.id, ...req.body }));
  }

  /** A listing the caller may not see answers 404, the same as one that is not there. */
  async get(req: FastifyRequest<{ Params: { id: string }; Querystring: NightRangeBody }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetCalendarQueryHandler)
      .handle({ listingId: req.params.id, from: req.query.from, to: req.query.to }, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 400).send({ message: result.error.message });
    return result.data;
  }

  /** The nights a listing's confirmed bookings take in a year, and its city's cap; a year that is not YYYY, or a caller who may not see the listing, is refused. */
  async nightsBooked(
    req: FastifyRequest<{ Params: { id: string }; Querystring: { year: string } }>,
    reply: FastifyReply,
  ) {
    const result = await this.#module
      .getQuery(GetNightsBookedQueryHandler)
      .handle({ listingId: req.params.id, year: req.query.year }, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 400).send({ message: result.error.message });
    return result.data;
  }
}
