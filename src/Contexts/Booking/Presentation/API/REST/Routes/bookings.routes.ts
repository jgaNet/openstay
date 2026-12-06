import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyBookingController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyBookingController';
import {
  BookStayBodySchema,
  BookStayResSchema,
  CancelBookingResSchema,
  ChangeBookingDatesBodySchema,
  ChangeBookingDatesResSchema,
  ConfirmArrivalResSchema,
  GetArrivalInstructionsResSchema,
  DateChangePreviewQuerySchema,
  DateChangePreviewResSchema,
  DecideBookingRequestResSchema,
  GetBookingConditionsResSchema,
  GetBookingHistoryResSchema,
  GetBookingResSchema,
  ListBookingsResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/bookings.routes.schema';

/** Mounted at the root: a traveller books from a quote, the host accepts or declines a request, either party cancels a confirmed booking, the traveller previews and moves a confirmed booking to other dates, the traveller confirms the arrival and reads its instructions, and the traveller and the host read the bookings and their history, at the paths below. */
export const bookingRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyBookingController({ module: bookingModule });

  fastify.post(
    '/bookings',
    { schema: { tags: ['bookings'], body: BookStayBodySchema, response: BookStayResSchema } },
    controller.book.bind(controller),
  );

  fastify.post(
    '/bookings/:id/accept',
    // No body schema: the body is optional (the web sends none), and the controller checks its shape (ADR 100).
    { schema: { tags: ['bookings'], response: DecideBookingRequestResSchema } },
    controller.accept.bind(controller),
  );

  fastify.post(
    '/bookings/:id/decline',
    { schema: { tags: ['bookings'], response: DecideBookingRequestResSchema } },
    controller.decline.bind(controller),
  );

  fastify.post(
    '/bookings/:id/cancel',
    // No body schema: the body is optional (the web sends none, Fastify would refuse its absence), and the controller checks its shape.
    { schema: { tags: ['bookings'], response: CancelBookingResSchema } },
    controller.cancel.bind(controller),
  );

  fastify.post(
    '/bookings/:id/change-dates',
    { schema: { tags: ['bookings'], body: ChangeBookingDatesBodySchema, response: ChangeBookingDatesResSchema } },
    controller.changeDates.bind(controller),
  );

  fastify.get(
    '/bookings/:id/change-dates/preview',
    {
      schema: { tags: ['bookings'], querystring: DateChangePreviewQuerySchema, response: DateChangePreviewResSchema },
    },
    controller.changeDatesPreview.bind(controller),
  );

  fastify.get(
    '/bookings/mine',
    { schema: { tags: ['bookings'], response: ListBookingsResSchema } },
    controller.mine.bind(controller),
  );

  fastify.get(
    '/bookings/:id',
    { schema: { tags: ['bookings'], response: GetBookingResSchema } },
    controller.getBooking.bind(controller),
  );

  fastify.get(
    '/bookings/:id/history',
    { schema: { tags: ['bookings'], response: GetBookingHistoryResSchema } },
    controller.getHistory.bind(controller),
  );

  fastify.post(
    '/bookings/:id/confirm-arrival',
    { schema: { tags: ['bookings'], response: ConfirmArrivalResSchema } },
    controller.confirmArrival.bind(controller),
  );

  fastify.get(
    '/bookings/:id/arrival-instructions',
    { schema: { tags: ['bookings'], response: GetArrivalInstructionsResSchema } },
    controller.getArrivalInstructions.bind(controller),
  );

  fastify.get(
    '/bookings/:id/conditions',
    { schema: { tags: ['bookings'], response: GetBookingConditionsResSchema } },
    controller.getConditions.bind(controller),
  );

  fastify.get(
    '/listings/:id/bookings',
    { schema: { tags: ['listings'], response: ListBookingsResSchema } },
    controller.ofListing.bind(controller),
  );

  done();
};
