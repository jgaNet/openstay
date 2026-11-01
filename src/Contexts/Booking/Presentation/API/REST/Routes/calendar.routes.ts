import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyCalendarController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyCalendarController';
import {
  CalendarCommandResSchema,
  CalendarParamsSchema,
  CalendarQuerySchema,
  GetCalendarResSchema,
  NightRangeBodySchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/calendar.routes.schema';

/** Mounted at the root with Booking's other routes, next to Listings' own: a listing's calendar is Booking's. */
export const calendarRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyCalendarController({ module: bookingModule });
  const tags = ['booking'];
  const onRange = {
    tags,
    params: CalendarParamsSchema,
    body: NightRangeBodySchema,
    response: CalendarCommandResSchema,
  };

  fastify.post('/listings/:id/block', { schema: onRange }, controller.blockNights.bind(controller));
  fastify.post('/listings/:id/unblock', { schema: onRange }, controller.unblockNights.bind(controller));
  fastify.get(
    '/listings/:id/calendar',
    {
      schema: { tags, params: CalendarParamsSchema, querystring: CalendarQuerySchema, response: GetCalendarResSchema },
    },
    controller.getCalendar.bind(controller),
  );

  done();
};
