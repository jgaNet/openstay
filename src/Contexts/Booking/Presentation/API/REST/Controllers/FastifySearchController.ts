import { FastifyReply, FastifyRequest } from 'fastify';

import { Exception } from '@Architecture/Domain';
import { Module } from '@Architecture/Application';

import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries';

type SearchQuery = { city?: string; checkIn?: string; checkOut?: string; guests?: string };

export class FastifySearchController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** `200 [listing]` in the stated order; `400` for a search that makes no sense. */
  async searchListings(req: FastifyRequest<{ Querystring: SearchQuery }>, reply: FastifyReply) {
    const { city, checkIn, checkOut, guests } = req.query;
    const result = await this.#module
      .getQuery(SearchListingsQueryHandler)
      .handle(
        { city, checkIn, checkOut, guests: guests === undefined || guests === '' ? undefined : Number(guests) },
        req.executionContext,
      );
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    reply.code(400);
    return { message: error.message, type: error.type };
  }
}
