import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifySearchController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifySearchController';
import {
  SearchListingsResSchema,
  SearchQuerySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/search.routes.schema';

/** Registered under `/listings`, next to Listings' own routes: a search is `GET /v1/listings?city=…`. */
export const searchRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifySearchController({ module: bookingModule });
  fastify.get(
    '/',
    { schema: { tags: ['booking'], querystring: SearchQuerySchema, response: SearchListingsResSchema } },
    controller.searchListings.bind(controller),
  );
  done();
};
