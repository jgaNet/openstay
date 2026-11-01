import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyCalendarController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyCalendarController';
import {
  ActionResSchema,
  CalendarQuerySchema,
  GetCalendarResSchema,
  NightRangeBodySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/calendar.routes.schema';

/** Mounted under /listings: a listing's calendar and the nights its host blocks and frees. */
export const calendarRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyCalendarController({ module: bookingModule });

  fastify.post(
    '/:id/block',
    { schema: { tags: ['listings'], body: NightRangeBodySchema, response: ActionResSchema } },
    controller.block.bind(controller),
  );

  fastify.post(
    '/:id/unblock',
    { schema: { tags: ['listings'], body: NightRangeBodySchema, response: ActionResSchema } },
    controller.unblock.bind(controller),
  );

  fastify.get(
    '/:id/calendar',
    { schema: { tags: ['listings'], querystring: CalendarQuerySchema, response: GetCalendarResSchema } },
    controller.get.bind(controller),
  );

  done();
};
