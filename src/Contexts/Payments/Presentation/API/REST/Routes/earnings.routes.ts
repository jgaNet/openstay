import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyEarningsController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyEarningsController';
import {
  GetMyEarningsQuerySchema,
  GetMyEarningsResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/earnings.routes.schema';

/** Mounted at the root, with the full path (ADR 16, ADR 30): a host reads what they earned by month, from the ledger (ADR 50). */
export const earningsRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const earnings = new FastifyEarningsController({ module: paymentsModule });

  fastify.get(
    '/hosts/me/earnings',
    {
      schema: {
        tags: ['payments'],
        querystring: GetMyEarningsQuerySchema,
        response: GetMyEarningsResSchema,
      },
    },
    earnings.readEarnings.bind(earnings),
  );

  done();
};
