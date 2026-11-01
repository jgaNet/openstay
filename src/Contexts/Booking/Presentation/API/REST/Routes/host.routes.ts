import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { HostController } from '@Contexts/Booking/Presentation/API/REST/Controllers/HostController';
import { CalendarController } from '@Contexts/Booking/Presentation/API/REST/Controllers/CalendarController';
import { BookingListResSchema } from '@Contexts/Booking/Presentation/API/REST/Routes/booking.routes.schema';
import {
  BulkNightsBodySchema,
  HostOccupancyResSchema,
  HostRangeQuerySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/host.routes.schema';

export const hostRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const hostController = new HostController({ module: bookingModule });
  const calendarController = new CalendarController({ module: bookingModule });

  fastify.get(
    '/hosts/me/bookings',
    { schema: { tags: ['booking'], querystring: HostRangeQuerySchema, response: { 200: BookingListResSchema } } },
    hostController.bookings.bind(hostController),
  );

  fastify.get(
    '/hosts/me/occupancy',
    { schema: { tags: ['booking'], querystring: HostRangeQuerySchema, response: { 200: HostOccupancyResSchema } } },
    hostController.occupancy.bind(hostController),
  );

  fastify.post(
    '/hosts/me/block',
    { schema: { tags: ['booking'], body: BulkNightsBodySchema } },
    calendarController.blockListings.bind(calendarController),
  );

  done();
};
