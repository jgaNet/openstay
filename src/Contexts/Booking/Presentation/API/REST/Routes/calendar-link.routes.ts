import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyCalendarLinkController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyCalendarLinkController';
import {
  ExportCalendarResSchema,
  GetCalendarLinkResSchema,
  RotateCalendarLinkResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/calendar-link.routes.schema';

/** Mounted at the root: a listing's calendar address, its replacement, and the calendar file the address reads. */
export const calendarLinkRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyCalendarLinkController({ module: bookingModule });

  fastify.get(
    '/listings/:id/calendar-link',
    { schema: { tags: ['listings'], response: GetCalendarLinkResSchema } },
    controller.getLink.bind(controller),
  );

  fastify.post(
    '/listings/:id/calendar-link/rotate',
    { schema: { tags: ['listings'], response: RotateCalendarLinkResSchema } },
    controller.rotateLink.bind(controller),
  );

  fastify.get(
    '/calendars/:secret.ics',
    { schema: { tags: ['calendars'], response: ExportCalendarResSchema } },
    controller.exportFile.bind(controller),
  );

  done();
};
