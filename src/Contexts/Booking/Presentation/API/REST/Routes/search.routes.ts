import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { SearchController } from '@Contexts/Booking/Presentation/API/REST/Controllers/SearchController';
import {
  FoundListingsResSchema,
  SearchQuerySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/search.routes.schema';

export const searchRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const searchController = new SearchController({ module: bookingModule });

  fastify.get(
    '/listings',
    { schema: { tags: ['booking'], querystring: SearchQuerySchema, response: { 200: FoundListingsResSchema } } },
    searchController.search.bind(searchController),
  );

  done();
};
