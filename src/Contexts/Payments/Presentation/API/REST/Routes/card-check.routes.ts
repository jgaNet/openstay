import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyCardCheckController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyCardCheckController';
import {
  GetCardCheckResSchema,
  VerifyCardBodySchema,
  VerifyCardResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/card-check.routes.schema';

/**
 * Mounted at the root, with full paths (ADR 16): a traveller has their card verified at the provider, never charged, and reads their
 * card check; a free stay is asked for once it is verified (the free-hosting storm).
 */
export const cardCheckRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyCardCheckController({ module: paymentsModule });

  fastify.post(
    '/travellers/me/card-check',
    { schema: { tags: ['payments'], body: VerifyCardBodySchema, response: VerifyCardResSchema } },
    controller.verifyCard.bind(controller),
  );

  fastify.get(
    '/travellers/me/card-check',
    { schema: { tags: ['payments'], response: GetCardCheckResSchema } },
    controller.cardCheck.bind(controller),
  );

  done();
};
