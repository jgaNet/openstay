import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { GetMyFavouritesQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyFavourites/GetMyFavouritesQueryHandler';

export class FastifyFavouriteController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** The signed-in account's own favourites, the most recently saved first. A caller nobody signed in is a 401. */
  async getFavourites(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyFavouritesQueryHandler).handle(undefined, req.executionContext);

    if (result.isFailure()) return reply.code(403).send({ message: result.error.message });
    return result.data;
  }
}
