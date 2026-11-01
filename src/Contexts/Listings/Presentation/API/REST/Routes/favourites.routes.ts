import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyListingController } from '@Contexts/Listings/Presentation/API/REST/Controllers/FastifyListingController';
import { FavouritesResSchema } from '@Contexts/Listings/Presentation/API/REST/Routes/listings.routes.schema';

/** The signed-in traveller's favourites under /v1/favourites: a query, answered at once. Saving and removing are under /v1/listings. */
export const favouriteRoutes = function (
  fastify: FastifyInstance,
  { listingsModule }: { listingsModule: Module },
  done: () => void,
) {
  const controller = new FastifyListingController({ module: listingsModule });

  fastify.get(
    '/favourites',
    { schema: { tags: ['favourites'], response: FavouritesResSchema } },
    controller.favourites.bind(controller),
  );

  done();
};
