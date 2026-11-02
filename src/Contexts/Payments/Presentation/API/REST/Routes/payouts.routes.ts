import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyPayoutAccountController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyPayoutAccountController';
import {
  GetPayoutAccountResSchema,
  OpenPayoutAccountResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/payouts.routes.schema';

/** Mounted at the root, with full paths (ADR 16): a host opens and reads their own payout account. */
export const payoutRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPayoutAccountController({ module: paymentsModule });

  fastify.post(
    '/hosts/me/payout-account',
    { schema: { tags: ['payments'], response: OpenPayoutAccountResSchema } },
    controller.open.bind(controller),
  );

  fastify.get(
    '/hosts/me/payout-account',
    { schema: { tags: ['payments'], response: GetPayoutAccountResSchema } },
    controller.get.bind(controller),
  );

  done();
};
