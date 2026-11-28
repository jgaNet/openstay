import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyHoldController } from '@Contexts/Booking/Presentation/API/REST/Controllers/FastifyHoldController';
import {
  HoldBodySchema,
  HoldNightsResSchema,
  MyHoldsResSchema,
  ReleaseHoldResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/holds.routes.schema';

/** Mounted at the root: a traveller holds nights while deciding, releases a hold, and reads their holds still running. */
export const holdRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const controller = new FastifyHoldController({ module: bookingModule });

  fastify.post(
    '/holds',
    { schema: { tags: ['holds'], body: HoldBodySchema, response: HoldNightsResSchema } },
    controller.hold.bind(controller),
  );

  fastify.post(
    '/holds/:id/release',
    { schema: { tags: ['holds'], response: ReleaseHoldResSchema } },
    controller.release.bind(controller),
  );

  fastify.get(
    '/holds/mine',
    { schema: { tags: ['holds'], response: MyHoldsResSchema } },
    controller.myHolds.bind(controller),
  );

  done();
};
