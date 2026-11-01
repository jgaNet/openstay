import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyBookingController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyBookingController';
import {
  BookBodySchema,
  BookCommandResSchema,
  BookingParamsSchema,
  GetBookingHistoryResSchema,
  GetBookingResSchema,
  ListBookingsResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/booking.routes.schema';

/** Mounted at the root with Booking's other routes (storm book-instantly). */
export const bookingRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyBookingController({ module: bookingModule });
  const tags = ['booking'];

  fastify.post(
    '/bookings',
    { schema: { tags, body: BookBodySchema, response: BookCommandResSchema } },
    controller.bookStay.bind(controller),
  );
  fastify.post(
    '/bookings/:id/accept',
    { schema: { tags, params: BookingParamsSchema, response: BookCommandResSchema } },
    controller.acceptRequest.bind(controller),
  );
  fastify.post(
    '/bookings/:id/decline',
    { schema: { tags, params: BookingParamsSchema, response: BookCommandResSchema } },
    controller.declineRequest.bind(controller),
  );
  fastify.post(
    '/bookings/:id/cancel',
    { schema: { tags, params: BookingParamsSchema, response: BookCommandResSchema } },
    controller.cancelBooking.bind(controller),
  );
  fastify.get(
    '/bookings/mine',
    { schema: { tags, response: ListBookingsResSchema } },
    controller.getMyBookings.bind(controller),
  );
  fastify.get(
    '/bookings/:id',
    { schema: { tags, params: BookingParamsSchema, response: GetBookingResSchema } },
    controller.getBooking.bind(controller),
  );
  fastify.get(
    '/bookings/:id/history',
    { schema: { tags, params: BookingParamsSchema, response: GetBookingHistoryResSchema } },
    controller.getBookingHistory.bind(controller),
  );
  fastify.get(
    '/listings/:id/bookings',
    { schema: { tags, params: BookingParamsSchema, response: ListBookingsResSchema } },
    controller.getListingBookings.bind(controller),
  );

  done();
};
