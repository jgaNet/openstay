import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyPaymentCostsController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyPaymentCostsController';
import {
  PaymentCostsQuerySchema,
  PaymentCostsResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/payment-costs.routes.schema';

/** Mounted at the root, with the full path (ADR 16, ADR 30): an administrator reads a month's payment costs (feature 83). */
export const paymentCostsRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const costs = new FastifyPaymentCostsController({ module: paymentsModule });

  fastify.get(
    '/admin/payment-costs',
    {
      schema: {
        tags: ['payments'],
        querystring: PaymentCostsQuerySchema,
        response: PaymentCostsResSchema,
      },
    },
    costs.costsOfMonth.bind(costs),
  );

  done();
};
