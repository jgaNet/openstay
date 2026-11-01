import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifySearchController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifySearchController';
import {
  SearchListingsResSchema,
  SearchQuerySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/search.routes.schema';

/** Mounted under /listings: a search is the collection's read, GET /v1/listings. */
export const searchRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifySearchController({ module: bookingModule });

  fastify.get(
    '/',
    { schema: { tags: ['listings'], querystring: SearchQuerySchema, response: SearchListingsResSchema } },
    controller.search.bind(controller),
  );

  done();
};
