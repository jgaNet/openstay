import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { PayoutAccountController } from '@Contexts/Payments/Presentation/API/REST/Controllers/PayoutAccountController';
import {
  PayoutAccountResSchema,
  PayoutScheduleBodySchema,
  PayoutScheduleResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/payout-account.routes.schema';

export const payoutAccountRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new PayoutAccountController({ module: paymentsModule });

  fastify.post(
    '/hosts/me/payout-account',
    { schema: { tags: ['payments'], response: { 200: PayoutAccountResSchema } } },
    controller.open.bind(controller),
  );

  fastify.get(
    '/hosts/me/payout-account',
    { schema: { tags: ['payments'], response: { 200: PayoutAccountResSchema } } },
    controller.get.bind(controller),
  );

  fastify.put(
    '/hosts/me/payout-schedule',
    { schema: { tags: ['payments'], body: PayoutScheduleBodySchema } },
    controller.setSchedule.bind(controller),
  );

  fastify.get(
    '/hosts/me/payout-schedule',
    { schema: { tags: ['payments'], response: { 200: PayoutScheduleResSchema } } },
    controller.getSchedule.bind(controller),
  );

  done();
};
