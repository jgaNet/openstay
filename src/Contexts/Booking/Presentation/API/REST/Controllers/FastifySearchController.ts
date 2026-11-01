import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';

type SearchQuerystring = { city?: string; checkIn?: string; checkOut?: string; guests?: string };

export class FastifySearchController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Anyone may search. A search that makes no sense is a 400 with the rule it broke; a query's answer is read at once. */
  async search(req: FastifyRequest<{ Querystring: SearchQuerystring }>, reply: FastifyReply) {
    const { city, checkIn, checkOut, guests } = req.query;
    // The query string is text: the number of guests is read as a number here, and the domain refuses what is not one.
    const result = await this.#module.getQuery(SearchListingsQueryHandler).handle(
      {
        city,
        checkIn,
        checkOut,
        guests: guests === undefined ? undefined : Number(guests),
      },
      req.executionContext,
    );

    if (result.isFailure()) return reply.code(400).send({ message: result.error.message });
    return result.data;
  }
}
