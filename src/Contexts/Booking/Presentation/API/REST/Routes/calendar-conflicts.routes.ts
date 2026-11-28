import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyCalendarConflictsController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyCalendarConflictsController';
import { GetCalendarConflictsResSchema } from '@Contexts/Booking/Presentation/API/REST/Routes/calendar-conflicts.routes.schema';

/** Mounted at the root: the conflicts of a listing's calendar, where an imported event shares nights with a booking (feature 97). */
export const calendarConflictsRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyCalendarConflictsController({ module: bookingModule });

  fastify.get(
    '/listings/:id/calendar-conflicts',
    { schema: { tags: ['listings'], response: GetCalendarConflictsResSchema } },
    controller.conflicts.bind(controller),
  );

  done();
};
