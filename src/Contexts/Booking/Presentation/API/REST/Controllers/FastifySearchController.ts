import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';
import { SearchFields } from '@Contexts/Booking/Domain/Search/StaySearch';

/** The search's HTTP face: a query, answered at once; a search that makes no sense is answered 400. */
export class FastifySearchController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async search(
    req: FastifyRequest<{ Querystring: Record<keyof SearchFields, string | undefined> }>,
    reply: FastifyReply,
  ) {
    const { city, checkIn, checkOut, guests } = req.query;
    // A query string is text: the number of guests is read as a number here, and whether it makes sense is the domain's.
    const fields: SearchFields = {
      city,
      checkIn,
      checkOut,
      guests: guests === undefined ? undefined : Number(guests),
    };
    const result = await this.#module.getQuery(SearchListingsQueryHandler).handle(fields, req.executionContext);

    if (result.isFailure()) return reply.code(400).send({ message: result.error.message });
    return result.data;
  }
}
