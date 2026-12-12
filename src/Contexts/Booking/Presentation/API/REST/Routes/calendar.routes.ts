import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyCalendarController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyCalendarController';
import {
  ActionResSchema,
  CalendarQuerySchema,
  GetCalendarResSchema,
  NightRangeBodySchema,
  NightRestrictionsBodySchema,
  NightsBookedQuerySchema,
  GetNightsBookedResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/calendar.routes.schema';

/** Mounted at the root: a listing's calendar and the nights its host blocks and frees, each route writes its full path. */
export const calendarRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyCalendarController({ module: bookingModule });

  fastify.post(
    '/listings/:id/block',
    { schema: { tags: ['listings'], body: NightRangeBodySchema, response: ActionResSchema } },
    controller.block.bind(controller),
  );

  fastify.post(
    '/listings/:id/unblock',
    { schema: { tags: ['listings'], body: NightRangeBodySchema, response: ActionResSchema } },
    controller.unblock.bind(controller),
  );

  fastify.put(
    '/listings/:id/night-restrictions',
    { schema: { tags: ['listings'], body: NightRestrictionsBodySchema, response: ActionResSchema } },
    controller.restrict.bind(controller),
  );

  fastify.get(
    '/listings/:id/calendar',
    { schema: { tags: ['listings'], querystring: CalendarQuerySchema, response: GetCalendarResSchema } },
    controller.get.bind(controller),
  );

  fastify.get(
    '/listings/:id/nights-booked',
    { schema: { tags: ['listings'], querystring: NightsBookedQuerySchema, response: GetNightsBookedResSchema } },
    controller.nightsBooked.bind(controller),
  );

  done();
};
