import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { BlockNightsInListingsCommandEvent } from '@Contexts/Booking/Application/Commands/BlockNightsInListings/BlockNightsInListingsCommandEvent';
import { GetHostBookingsQueryHandler } from '@Contexts/Booking/Application/Queries/GetHostBookings/GetHostBookingsQueryHandler';
import { GetHostDayQueryHandler } from '@Contexts/Booking/Application/Queries/GetHostDay/GetHostDayQueryHandler';
import { GetHostOccupancyQueryHandler } from '@Contexts/Booking/Application/Queries/GetHostOccupancy/GetHostOccupancyQueryHandler';
import { GetBookingSourcesQueryHandler } from '@Contexts/Booking/Application/Queries/GetBookingSources/GetBookingSourcesQueryHandler';

type RangeQuery = { from: string; to: string };
type BlockBody = { listingIds: string[]; from: string; to: string };

/** A host's dashboard over HTTP: the bookings of all their listings, and each listing's occupancy, over a range of nights. */
export class FastifyHostController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async bookings(req: FastifyRequest<{ Querystring: RangeQuery }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetHostBookingsQueryHandler)
      .handle({ from: req.query.from, to: req.query.to }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** The host's day, on OpenStay's clock (the host-today storm): arrivals, departures, stays under way, requests to answer. */
  async day(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetHostDayQueryHandler).handle({}, req.executionContext);
    return this.#answer(result, reply);
  }

  async occupancy(req: FastifyRequest<{ Querystring: RangeQuery }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetHostOccupancyQueryHandler)
      .handle({ from: req.query.from, to: req.query.to }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** Where the host's confirmed stays of a year came from, per month and per source (the direct-channel storm). */
  async bookingSources(req: FastifyRequest<{ Querystring: { year: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetBookingSourcesQueryHandler)
      .handle({ year: req.query.year }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** Accepted at once: every listing named is blocked, or none is; a listing the caller does not host is the operation's error. */
  async blockNights(req: FastifyRequest<{ Body: BlockBody }>, reply: FastifyReply) {
    return reply.acceptCommand(BlockNightsInListingsCommandEvent.set({ ...req.body }));
  }

  /** An account that is not a host is refused with 403; a range or a year that makes no sense is a 400 that names the rule. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      return reply.code(result.error.type === 'NotAHost' ? 403 : 400).send({ message: result.error.message });
    }
    return result.data;
  }
}
