import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyHoldController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyHoldController';

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

/** The shapes only: which nights may be held, and for how many guests, is the domain's to refuse behind the 202 (ADR 24). */
const HoldBodySchema = {
  type: 'object',
  required: ['listingId', 'checkIn', 'checkOut', 'guests'],
  properties: {
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
  },
} as const;

const ParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'string' } },
} as const;

const AcceptedResSchema = {
  202: {
    description: 'Accepted: the hold id is the operation result, read at GET /v1/operations/:operationId',
    type: 'object',
    required: ['operationId'],
    properties: { operationId: { type: 'string', format: 'uuid' } },
  },
  400: RefusedSchema,
} as const;

const HoldSchema = {
  type: 'object',
  required: ['id', 'listingId', 'checkIn', 'checkOut', 'guests', 'expiresAt'],
  properties: {
    id: { type: 'string' },
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'number' },
    expiresAt: { type: 'string' },
  },
} as const;

/**
 * The holds under /v1/holds: holding and releasing are commands answered 202; the traveller's running holds are a query, to the
 * signed-in traveller alone (ADR 24). A context is mounted once, at the root, so each route states its full path (see createApplication).
 */
export const holdRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyHoldController({ module: bookingModule });

  fastify.post(
    '/holds',
    { schema: { tags: ['holds'], body: HoldBodySchema, response: AcceptedResSchema } },
    controller.holdNights.bind(controller),
  );

  fastify.post(
    '/holds/:id/release',
    { schema: { tags: ['holds'], params: ParamsSchema, response: AcceptedResSchema } },
    controller.releaseHold.bind(controller),
  );

  fastify.get(
    '/holds/mine',
    {
      schema: {
        tags: ['holds'],
        response: {
          200: { description: 'Success: the holds still running', type: 'array', items: HoldSchema },
          401: RefusedSchema,
        },
      },
    },
    controller.listMyHolds.bind(controller),
  );

  done();
};
