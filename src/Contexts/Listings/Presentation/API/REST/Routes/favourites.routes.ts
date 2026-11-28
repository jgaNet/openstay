import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyFavouriteController } from '@Contexts/Listings/Presentation/API/REST/Controllers/FastifyFavouriteController';
import { GetFavouritesResSchema } from '@Contexts/Listings/Presentation/API/REST/Routes/favourites.routes.schema';

/** The favourites of the signed-in account. Saving and removing a listing are routes under /listings (see listings.routes.ts). */
export const favouriteRoutes = function (
  fastify: FastifyInstance,
  { listingsModule }: { listingsModule: Module },
  done: () => void,
) {
  const controller = new FastifyFavouriteController({ module: listingsModule });

  fastify.get(
    '/favourites',
    { schema: { tags: ['favourites'], response: GetFavouritesResSchema } },
    controller.getFavourites.bind(controller),
  );

  done();
};
