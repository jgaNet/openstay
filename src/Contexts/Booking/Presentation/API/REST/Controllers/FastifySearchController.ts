import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { GetListingIndexQueryHandler } from '@Contexts/Booking/Application/Queries/GetListingIndex/GetListingIndexQueryHandler';
import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';

type SearchQuerystring = {
  city?: string;
  south?: string;
  west?: string;
  north?: string;
  east?: string;
  region?: string;
  checkIn?: string;
  checkOut?: string;
  guests?: string;
  maxPrice?: string;
  currency?: string;
  display?: string;
  amenities?: string;
  settings?: string;
  pets?: string;
  free?: string;
  venues?: string;
  eventType?: string;
  instant?: string;
  cancellation?: string;
  verified?: string;
  minRating?: string;
  deals?: string;
  writtenIn?: string;
  travelFrom?: string;
  travelMinutes?: string;
  travelMode?: string;
  sort?: string;
  example?: string;
};

export class FastifySearchController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Anyone may search. A search that makes no sense is a 400 with the rule it broke; a query's answer is read at once. */
  async search(req: FastifyRequest<{ Querystring: SearchQuerystring }>, reply: FastifyReply) {
    const {
      city,
      south,
      west,
      north,
      east,
      region,
      checkIn,
      checkOut,
      guests,
      maxPrice,
      currency,
      display,
      amenities,
      settings,
      pets,
      free,
      venues,
      eventType,
      instant,
      cancellation,
      verified,
      minRating,
      deals,
      writtenIn,
      travelFrom,
      travelMinutes,
      travelMode,
      sort,
      example,
    } = req.query;
    // The reader's language is read as the header came: Listings matches it, and the search finds the same listings for every language.
    // The query string is text: the number of guests is read as a number here, and the area's edges and the filters are read by the domain, which refuses what does not make sense.
    const result = await this.#module.getQuery(SearchListingsQueryHandler).handle(
      {
        city,
        south,
        west,
        north,
        east,
        region,
        checkIn,
        checkOut,
        guests: guests === undefined ? undefined : Number(guests),
        maxPrice,
        currency,
        display,
        amenities,
        settings,
        pets,
        free,
        venues,
        eventType,
        instant,
        cancellation,
        verified,
        minRating,
        deals,
        writtenIn,
        travelFrom,
        travelMinutes,
        travelMode,
        sort,
        example,
        acceptLanguage: req.headers['accept-language'] ?? null,
      },
      req.executionContext,
    );

    if (result.isFailure()) return reply.code(400).send({ error: result.error.type, message: result.error.message });
    // The order the listings are in is stated, so a client knows which order it is looking at (ADR 64).
    reply.header('X-Order', result.data.order);
    return result.data.listings;
  }

  /** Anyone reads the index of the listings the search shows (ADR 136); it refuses nothing. */
  async index(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetListingIndexQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return reply.code(400).send({ error: result.error.type, message: result.error.message });
    return result.data;
  }
}
