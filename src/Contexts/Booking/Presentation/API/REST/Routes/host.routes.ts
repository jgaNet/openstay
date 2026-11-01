import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyHostController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyHostController';
import { BookingSchema } from '@Contexts/Booking/Presentation/API/REST/Routes/booking.routes';

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

/** The shapes only: which nights a range may name (a real day, at least one night, at most 365) is the domain's to refuse. */
const RangeQuerySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: {
    from: { type: 'string' },
    to: { type: 'string' },
  },
} as const;

const OccupancySchema = {
  type: 'object',
  required: ['listingId', 'availableNights', 'bookedNights', 'occupancy'],
  properties: {
    listingId: { type: 'string' },
    availableNights: { type: 'number' },
    bookedNights: { type: 'number' },
    occupancy: {
      type: 'number',
      description: 'The booked nights as a whole percentage of the bookable ones, rounded down',
    },
  },
} as const;

/** The host's dashboard under /v1/hosts/me: both are queries, for a signed-in host, over a range of nights (ADR 25). */
export const hostRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyHostController({ module: bookingModule });

  fastify.get(
    '/hosts/me/bookings',
    {
      schema: {
        tags: ['hosts'],
        querystring: RangeQuerySchema,
        response: {
          200: {
            description: 'Success, in check-in order, then listing, then booking',
            type: 'array',
            items: BookingSchema,
          },
          400: RefusedSchema,
          401: RefusedSchema,
        },
      },
    },
    controller.bookings.bind(controller),
  );

  fastify.get(
    '/hosts/me/occupancy',
    {
      schema: {
        tags: ['hosts'],
        querystring: RangeQuerySchema,
        response: {
          200: { description: 'Success, in listing id order', type: 'array', items: OccupancySchema },
          400: RefusedSchema,
          401: RefusedSchema,
        },
      },
    },
    controller.occupancy.bind(controller),
  );

  done();
};
