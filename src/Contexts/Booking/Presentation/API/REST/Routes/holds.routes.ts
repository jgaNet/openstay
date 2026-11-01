import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { HoldController } from '@Contexts/Booking/Presentation/API/REST/Controllers/HoldController';
import {
  HoldBodySchema,
  HoldIdResSchema,
  HoldListResSchema,
} from '@Contexts/Booking/Presentation/API/REST/Routes/holds.routes.schema';

export const holdRoutes = function (
  fastify: FastifyInstance,
  { bookingModule }: { bookingModule: Module },
  done: () => void,
) {
  const holdController = new HoldController({ module: bookingModule });

  fastify.post(
    '/holds',
    { schema: { tags: ['booking'], body: HoldBodySchema, response: { 201: HoldIdResSchema } } },
    holdController.hold.bind(holdController),
  );

  fastify.post('/holds/:id/release', {}, holdController.release.bind(holdController));

  fastify.get(
    '/holds/mine',
    { schema: { tags: ['booking'], response: { 200: HoldListResSchema } } },
    holdController.getMyHolds.bind(holdController),
  );

  done();
};
