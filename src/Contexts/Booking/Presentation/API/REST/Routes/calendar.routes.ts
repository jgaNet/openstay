import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { CalendarController } from '@Contexts/Booking/Presentation/API/REST/Controllers/CalendarController';
import {
  CalendarQuerySchema,
  CalendarResSchema,
  NightsBodySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/calendar.routes.schema';

export const calendarRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const calendarController = new CalendarController({ module: bookingModule });

  fastify.post(
    '/listings/:id/block',
    { schema: { tags: ['booking'], body: NightsBodySchema } },
    calendarController.block.bind(calendarController),
  );

  fastify.post(
    '/listings/:id/unblock',
    { schema: { tags: ['booking'], body: NightsBodySchema } },
    calendarController.unblock.bind(calendarController),
  );

  fastify.get(
    '/listings/:id/calendar',
    { schema: { tags: ['booking'], querystring: CalendarQuerySchema, response: { 200: CalendarResSchema } } },
    calendarController.calendar.bind(calendarController),
  );

  done();
};
