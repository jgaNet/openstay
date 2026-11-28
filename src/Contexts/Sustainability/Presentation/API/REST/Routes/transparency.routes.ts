import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyTransparencyController } from '@Contexts/Sustainability/Presentation/API/REST/Controllers/FastifyTransparencyController';
import {
  GetTransparencyQuerySchema,
  GetTransparencyResSchema,
  SetRunningCostsBodySchema,
  SetRunningCostsResSchema,
} from '@Contexts/Sustainability/Presentation/API/REST/Routes/transparency.routes.schema';

/** Mounted at the root, with the full paths: a month's running costs, entered by an administrator, and a month's transparency figures, read by anyone (feature 82). */
export const transparencyRoutes = function (
  fastify: FastifyInstance,
  { sustainabilityModule }: { sustainabilityModule: Module },
  done: () => void,
) {
  const controller = new FastifyTransparencyController({ module: sustainabilityModule });

  fastify.put(
    '/admin/running-costs/:month',
    {
      schema: {
        tags: ['transparency'],
        body: SetRunningCostsBodySchema,
        response: SetRunningCostsResSchema,
      },
    },
    controller.set.bind(controller),
  );

  fastify.get(
    '/transparency',
    {
      schema: {
        tags: ['transparency'],
        querystring: GetTransparencyQuerySchema,
        response: GetTransparencyResSchema,
      },
    },
    controller.get.bind(controller),
  );

  done();
};
