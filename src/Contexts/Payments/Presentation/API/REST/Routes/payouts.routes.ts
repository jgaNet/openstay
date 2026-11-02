import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyPayoutAccountController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyPayoutAccountController';
import { FastifyPayoutsController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyPayoutsController';
import {
  GetMyPayoutsResSchema,
  GetPayoutAccountResSchema,
  OpenPayoutAccountResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/payouts.routes.schema';

/** Mounted at the root, with full paths (ADR 16): a host opens and reads their own payout account, and lists their payouts (ADR 37). */
export const payoutRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPayoutAccountController({ module: paymentsModule });
  const payouts = new FastifyPayoutsController({ module: paymentsModule });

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

  fastify.get(
    '/hosts/me/payouts',
    { schema: { tags: ['payments'], response: GetMyPayoutsResSchema } },
    payouts.list.bind(payouts),
  );

  done();
};
