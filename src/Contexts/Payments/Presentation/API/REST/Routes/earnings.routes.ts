import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { EarningsController } from '@Contexts/Payments/Presentation/API/REST/Controllers/EarningsController';
import {
  EarningsQuerySchema,
  EarningsResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/earnings.routes.schema';

/** The earnings of the signed-in host per month over a year (docs/adr/0049-earnings-by-month.md). */
export const earningsRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new EarningsController({ module: paymentsModule });

  fastify.get(
    '/hosts/me/earnings',
    { schema: { tags: ['payments'], querystring: EarningsQuerySchema, response: { 200: EarningsResSchema } } },
    controller.byMonth.bind(controller),
  );

  done();
};
