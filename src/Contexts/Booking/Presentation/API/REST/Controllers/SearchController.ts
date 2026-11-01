import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { Exception, UnknownException } from '@Architecture/Domain';

import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries';

/** What a search names on the wire: every value is text, and the number of guests is read as a number here. */
export interface SearchQueryString {
  city?: string;
  checkIn?: string;
  checkOut?: string;
  guests?: string;
  maxPrice?: string;
  amenities?: string;
  pets?: string;
  south?: string;
  west?: string;
  north?: string;
  east?: string;
}

/**
 * The search, as a request: a search that makes no sense is refused with 400 and the rule's message; a
 * failure that is not a refusal is the server's, 500.
 */
export class SearchController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async search(req: FastifyRequest<{ Querystring: SearchQueryString }>, reply: FastifyReply) {
    const { city, checkIn, checkOut, guests, maxPrice, amenities, pets, south, west, north, east } = req.query;
    const result = await this.#module.getQuery(SearchListingsQueryHandler).handle(
      // A guest count that is not a number is read as NaN and refused by the domain, like any other. The filters
      // stay text: the domain reads them and refuses what makes no sense.
      {
        city,
        checkIn,
        checkOut,
        guests: guests === undefined ? undefined : Number(guests),
        maxPrice,
        amenities,
        pets,
        // The box's edges stay text too: the domain reads them, and refuses a blank or non-numeric one by name.
        south,
        west,
        north,
        east,
      },
      req.executionContext,
    );
    if (result.isFailure()) return this.refuse(reply, result.error);
    return result.data;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    reply.code(error instanceof UnknownException ? 500 : 400);
    return { message: error.message };
  }
}
