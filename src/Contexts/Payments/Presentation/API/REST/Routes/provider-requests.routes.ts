import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyProviderRequestsController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyProviderRequestsController';
import {
  ProviderRequestsInFlightResSchema,
  ReleaseProviderRequestParamsSchema,
  ReleaseProviderRequestResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/provider-requests.routes.schema';

/** Mounted at the root, with the full paths: an administrator reads the requests to the provider with no certain answer and releases a held one (ADR 206). */
export const providerRequestsRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyProviderRequestsController({ module: paymentsModule });

  fastify.get(
    '/admin/provider-requests',
    { schema: { tags: ['payments'], response: ProviderRequestsInFlightResSchema } },
    controller.inFlight.bind(controller),
  );
  fastify.post(
    '/admin/provider-requests/:key/release',
    {
      schema: {
        tags: ['payments'],
        params: ReleaseProviderRequestParamsSchema,
        response: ReleaseProviderRequestResSchema,
      },
    },
    controller.release.bind(controller),
  );

  done();
};
