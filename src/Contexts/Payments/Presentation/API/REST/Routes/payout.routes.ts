import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { PayoutController } from '@Contexts/Payments/Presentation/API/REST/Controllers/PayoutController';
import { PayoutsResSchema } from '@Contexts/Payments/Presentation/API/REST/Routes/payout.routes.schema';

/** The payouts a host is paid: the signed-in account's own, the most recent first. */
export const payoutRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new PayoutController({ module: paymentsModule });

  fastify.get(
    '/hosts/me/payouts',
    { schema: { tags: ['payments'], response: { 200: PayoutsResSchema } } },
    controller.list.bind(controller),
  );

  done();
};
