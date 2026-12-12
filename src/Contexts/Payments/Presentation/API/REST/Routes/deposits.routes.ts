import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyDepositController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyDepositController';
import {
  DepositCommandResSchema,
  GetDepositResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/deposits.routes.schema';

/**
 * Mounted at the root, with full paths (ADR 16): an event venue's deposit, read by the booking's traveller and host side, held again by
 * the traveller once another card is verified, or waived by the host side, after the provider could not hold it (the event-venues storm).
 */
export const depositRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyDepositController({ module: paymentsModule });

  fastify.get(
    '/bookings/:id/deposit',
    { schema: { tags: ['payments'], response: GetDepositResSchema } },
    controller.deposit.bind(controller),
  );

  fastify.post(
    '/bookings/:id/deposit/hold',
    { schema: { tags: ['payments'], response: DepositCommandResSchema } },
    controller.retryDepositHold.bind(controller),
  );

  fastify.post(
    '/bookings/:id/deposit/waive',
    { schema: { tags: ['payments'], response: DepositCommandResSchema } },
    controller.waiveDeposit.bind(controller),
  );

  done();
};
