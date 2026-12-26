import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyHostController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyHostController';
import { ActionResSchema } from '@Contexts/Booking/Presentation/API/REST/Routes/calendar.routes.schema';
import {
  BlockNightsInListingsBodySchema,
  BookingSourcesQuerySchema,
  GetBookingSourcesResSchema,
  GetHostDayResSchema,
  GetHostOccupancyResSchema,
  HostRangeQuerySchema,
  ListHostBookingsResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/hosts.routes.schema';

/** Mounted at the root: a host reads the bookings of all their listings and each listing's occupancy, over a range of nights. */
export const hostRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyHostController({ module: bookingModule });

  fastify.get(
    '/hosts/me/bookings',
    { schema: { tags: ['hosts'], querystring: HostRangeQuerySchema, response: ListHostBookingsResSchema } },
    controller.bookings.bind(controller),
  );

  fastify.get(
    '/hosts/me/day',
    { schema: { tags: ['hosts'], response: GetHostDayResSchema } },
    controller.day.bind(controller),
  );

  fastify.get(
    '/hosts/me/occupancy',
    { schema: { tags: ['hosts'], querystring: HostRangeQuerySchema, response: GetHostOccupancyResSchema } },
    controller.occupancy.bind(controller),
  );

  fastify.get(
    '/hosts/me/booking-sources',
    { schema: { tags: ['hosts'], querystring: BookingSourcesQuerySchema, response: GetBookingSourcesResSchema } },
    controller.bookingSources.bind(controller),
  );

  fastify.post(
    '/hosts/me/block',
    { schema: { tags: ['hosts'], body: BlockNightsInListingsBodySchema, response: ActionResSchema } },
    controller.blockNights.bind(controller),
  );

  done();
};
