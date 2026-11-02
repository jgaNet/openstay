import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { ReconciliationController } from '@Contexts/Payments/Presentation/API/REST/Controllers/ReconciliationController';
import {
  ReconciliationQuerySchema,
  ReconciliationResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/reconciliation.routes.schema';

/** A day's reconciliation of the provider's transactions with OpenStay's own record, for an administrator. */
export const reconciliationRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new ReconciliationController({ module: paymentsModule });

  fastify.get(
    '/admin/reconciliation',
    {
      schema: {
        tags: ['payments'],
        querystring: ReconciliationQuerySchema,
        response: { 200: ReconciliationResSchema },
      },
    },
    controller.reconcile.bind(controller),
  );

  done();
};
