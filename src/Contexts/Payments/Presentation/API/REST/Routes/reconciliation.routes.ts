import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyReconciliationController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyReconciliationController';
import {
  ReconcileQuerySchema,
  ReconcileResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/reconciliation.routes.schema';

/** Mounted at the root, with the full path (ADR 16, ADR 30): an administrator reconciles a day with the provider (ADR 41). */
export const reconciliationRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const reconciliation = new FastifyReconciliationController({ module: paymentsModule });

  fastify.get(
    '/admin/reconciliation',
    {
      schema: {
        tags: ['payments'],
        querystring: ReconcileQuerySchema,
        response: ReconcileResSchema,
      },
    },
    reconciliation.reconcile.bind(reconciliation),
  );

  done();
};
