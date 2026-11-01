import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyCalendarController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyCalendarController';

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

const ParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

/** The shapes only: which nights a range may name (a real day, at least one night, at most 365) is the domain's. */
const RangeBodySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: {
    from: { type: 'string' },
    to: { type: 'string' },
  },
} as const;

const RangeQuerySchema = {
  type: 'object',
  required: ['from', 'to'],
  properties: {
    from: { type: 'string' },
    to: { type: 'string' },
  },
} as const;

const AcceptedResSchema = {
  202: {
    description: 'Accepted: the outcome is read at GET /v1/operations/:operationId',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string', format: 'uuid' } },
  },
  400: RefusedSchema,
} as const;

const CalendarResSchema = {
  200: {
    type: 'array',
    items: {
      type: 'object',
      required: ['date', 'available'],
      properties: {
        date: { type: 'string' },
        available: { type: 'boolean' },
      },
    },
  },
  400: RefusedSchema,
  404: RefusedSchema,
} as const;

/** The calendar under /v1/listings, beside the listings' own routes: changes are commands, the calendar a query. */
export const calendarRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyCalendarController({ module: bookingModule });

  fastify.post(
    '/listings/:id/block',
    { schema: { tags: ['listings'], params: ParamsSchema, body: RangeBodySchema, response: AcceptedResSchema } },
    controller.block.bind(controller),
  );

  fastify.post(
    '/listings/:id/unblock',
    { schema: { tags: ['listings'], params: ParamsSchema, body: RangeBodySchema, response: AcceptedResSchema } },
    controller.unblock.bind(controller),
  );

  fastify.get(
    '/listings/:id/calendar',
    {
      schema: { tags: ['listings'], params: ParamsSchema, querystring: RangeQuerySchema, response: CalendarResSchema },
    },
    controller.calendar.bind(controller),
  );

  done();
};
