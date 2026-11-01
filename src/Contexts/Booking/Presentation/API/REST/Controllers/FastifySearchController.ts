import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';
import { SearchFields } from '@Contexts/Booking/Domain/Search/StaySearch';

/** The query string of a search, as text. */
export interface SearchQuery {
  city?: string;
  south?: string;
  west?: string;
  north?: string;
  east?: string;
  checkIn?: string;
  checkOut?: string;
  guests?: string;
  maxPrice?: string;
  amenities?: string;
  pets?: string;
}

/** The search's HTTP face: a query, answered at once; a search that makes no sense is answered 400. */
export class FastifySearchController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async search(req: FastifyRequest<{ Querystring: SearchQuery }>, reply: FastifyReply) {
    const { city, checkIn, checkOut, guests, maxPrice, amenities, pets, south, west, north, east } = req.query;
    // A query string is text: the numbers are read as numbers here, the amenities are split on commas, and whether the
    // filters make sense is the domain's. An empty highest price is no maximum; an empty list names no amenity. The edges
    // of an area are numbers of degrees: an empty one is not a number, so the domain refuses it (ADR 18).
    const fields: SearchFields = {
      city,
      south: coordinate(south),
      west: coordinate(west),
      north: coordinate(north),
      east: coordinate(east),
      checkIn,
      checkOut,
      guests: guests === undefined ? undefined : Number(guests),
      maxPrice: maxPrice === undefined || maxPrice === '' ? undefined : Number(maxPrice),
      amenities: amenities
        ?.split(',')
        .map(name => name.trim())
        .filter(name => name.length > 0),
      pets,
    };
    const result = await this.#module.getQuery(SearchListingsQueryHandler).handle(fields, req.executionContext);

    if (result.isFailure()) return reply.code(400).send({ message: result.error.message });
    return result.data;
  }
}

/** An edge of an area as text: absent when not given, and not a number when empty, so that the domain refuses it. */
function coordinate(text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  return text.trim() === '' ? Number.NaN : Number(text);
}
