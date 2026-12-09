import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifySearchController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifySearchController';
import {
  ListingIndexResSchema,
  SearchListingsResSchema,
  SearchQuerySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/search.routes.schema';

/** Mounted at the root: a search is the collection's read, GET /v1/listings, so the route writes its full path. */
export const searchRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifySearchController({ module: bookingModule });

  fastify.get(
    '/listings',
    { schema: { tags: ['listings'], querystring: SearchQuerySchema, response: SearchListingsResSchema } },
    controller.search.bind(controller),
  );

  // Every listing the search shows, wherever it is: what the job that writes the site's indexable pages reads (ADR 136).
  fastify.get(
    '/listing-index',
    { schema: { tags: ['listings'], response: ListingIndexResSchema } },
    controller.index.bind(controller),
  );

  done();
};
