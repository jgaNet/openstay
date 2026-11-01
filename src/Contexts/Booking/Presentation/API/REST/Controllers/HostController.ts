import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { Exception, NotAllowedException, UnknownException } from '@Architecture/Domain';

import {
  GetHostBookingsQuery,
  GetHostBookingsQueryHandler,
  GetHostOccupancyQuery,
  GetHostOccupancyQueryHandler,
} from '@Contexts/Booking/Application/Queries';
import { NotAHost } from '@Contexts/Booking/Domain/ListingCalendar/CalendarExceptions';

/** The host's dashboard: read at once, a refusal mapped to its status here, with its name in the body. */
export class HostController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async bookings(req: FastifyRequest<{ Querystring: GetHostBookingsQuery }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetHostBookingsQueryHandler)
      .handle({ from: req.query.from, to: req.query.to }, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  async occupancy(req: FastifyRequest<{ Querystring: GetHostOccupancyQuery }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetHostOccupancyQueryHandler)
      .handle({ from: req.query.from, to: req.query.to }, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotAHost) reply.code(403);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(400);

    return { message: error.message };
  }
}
