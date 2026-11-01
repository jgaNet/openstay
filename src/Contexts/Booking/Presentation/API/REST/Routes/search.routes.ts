import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifySearchController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifySearchController';

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

/**
 * The shapes only: a query string is text, so every field is a string here; which values make a search that makes
 * sense (a city or an area, the four edges of an area together and in range, a stay of at least one night, a number of
 * guests of 1 or more, a highest price of 0 or more, amenities from the list, pets true or false) is the domain's to
 * refuse, answered 400.
 */
const SearchQuerySchema = {
  type: 'object',
  properties: {
    city: { type: 'string' },
    south: { type: 'string' },
    west: { type: 'string' },
    north: { type: 'string' },
    east: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'string' },
    maxPrice: { type: 'string' },
    amenities: { type: 'string' },
    pets: { type: 'string' },
  },
} as const;

const SearchResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        hostId: { type: 'string' },
        title: { type: 'string' },
        city: { type: 'string' },
        capacity: { type: 'number' },
        nightlyPrice: { type: 'number' },
        cleaningFee: { type: 'number' },
        cancellationPolicy: { type: 'string' },
        status: { type: 'string' },
      },
    },
  },
  400: RefusedSchema,
} as const;

/** The search under /v1/listings, beside the listings' own routes. */
export const searchRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifySearchController({ module: bookingModule });

  fastify.get(
    '/listings',
    { schema: { tags: ['listings'], querystring: SearchQuerySchema, response: SearchResSchema } },
    controller.search.bind(controller),
  );

  done();
};
