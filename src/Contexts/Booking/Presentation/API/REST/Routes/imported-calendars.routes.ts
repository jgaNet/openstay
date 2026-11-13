import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyImportedCalendarsController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyImportedCalendarsController';
import {
  GetImportedCalendarsResSchema,
  LinkOutsideCalendarsBodySchema,
  LinkOutsideCalendarsResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/imported-calendars.routes.schema';

/** Mounted at the root: the outside calendars a listing follows (feature 96). */
export const importedCalendarsRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyImportedCalendarsController({ module: bookingModule });

  fastify.put(
    '/listings/:id/imported-calendars',
    { schema: { tags: ['listings'], body: LinkOutsideCalendarsBodySchema, response: LinkOutsideCalendarsResSchema } },
    controller.link.bind(controller),
  );

  fastify.get(
    '/listings/:id/imported-calendars',
    { schema: { tags: ['listings'], response: GetImportedCalendarsResSchema } },
    controller.list.bind(controller),
  );

  done();
};
