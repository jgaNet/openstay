import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { ListingController } from '@Contexts/Listings/Presentation/API/REST/Controllers/ListingController';

/** The favourites response: each saved listing as it is now, the most recently saved first. */
const FavouriteResSchema = {
  type: 'object',
  required: ['id', 'title', 'city', 'nightlyPrice', 'status'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    city: { type: 'string' },
    nightlyPrice: { type: 'number' },
    status: { type: 'string' },
  },
};

/**
 * A signed-in account saves and removes a listing from its own favourites, and reads them back. The paths are
 * complete, mounted at the root, as the listings' are.
 */
export const favouriteRoutes = function (
  fastify: FastifyInstance,
  { listingsModule }: { listingsModule: Module },
  done: () => void,
) {
  const listingController = new ListingController({ module: listingsModule });

  fastify.post('/listings/:id/favourite', {}, listingController.favourite.bind(listingController));

  fastify.post('/listings/:id/unfavourite', {}, listingController.unfavourite.bind(listingController));

  fastify.get(
    '/favourites',
    { schema: { tags: ['favourites'], response: { 200: { type: 'array', items: FavouriteResSchema } } } },
    listingController.favourites.bind(listingController),
  );

  done();
};
