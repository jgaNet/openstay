import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { BookingController } from '@Contexts/Booking/Presentation/API/REST/Controllers/BookingController';
import {
  BookBodySchema,
  BookingHistoryResSchema,
  BookingConditionsResSchema,
  BookingIdResSchema,
  ChangeDatesBodySchema,
  BookingListResSchema,
  BookingResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/booking.routes.schema';

export const bookingRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const bookingController = new BookingController({ module: bookingModule });

  fastify.post(
    '/bookings',
    { schema: { tags: ['booking'], body: BookBodySchema, response: { 201: BookingIdResSchema } } },
    bookingController.book.bind(bookingController),
  );

  fastify.post('/bookings/:id/accept', {}, bookingController.accept.bind(bookingController));

  fastify.post('/bookings/:id/decline', {}, bookingController.decline.bind(bookingController));

  fastify.post('/bookings/:id/cancel', {}, bookingController.cancel.bind(bookingController));

  fastify.post(
    '/bookings/:id/change-dates',
    { schema: { tags: ['booking'], body: ChangeDatesBodySchema } },
    bookingController.changeDates.bind(bookingController),
  );

  fastify.get(
    '/bookings/mine',
    { schema: { tags: ['booking'], response: { 200: BookingListResSchema } } },
    bookingController.getMyBookings.bind(bookingController),
  );

  fastify.get(
    '/bookings/:id',
    { schema: { tags: ['booking'], response: { 200: BookingResSchema } } },
    bookingController.getBooking.bind(bookingController),
  );

  fastify.get(
    '/bookings/:id/history',
    { schema: { tags: ['booking'], response: { 200: BookingHistoryResSchema } } },
    bookingController.getBookingHistory.bind(bookingController),
  );

  fastify.get(
    '/bookings/:id/conditions',
    { schema: { tags: ['booking'], response: { 200: BookingConditionsResSchema } } },
    bookingController.getBookingConditions.bind(bookingController),
  );

  fastify.get(
    '/listings/:id/bookings',
    { schema: { tags: ['booking'], response: { 200: BookingListResSchema } } },
    bookingController.getListingBookings.bind(bookingController),
  );

  done();
};
