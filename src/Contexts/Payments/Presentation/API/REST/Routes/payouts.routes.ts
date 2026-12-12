import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyPayoutAccountController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyPayoutAccountController';
import { FastifyPayoutScheduleController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyPayoutScheduleController';
import { FastifyPayoutsController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyPayoutsController';
import {
  GetMyPayoutsResSchema,
  GetPayoutAccountResSchema,
  GetPayoutScheduleResSchema,
  GetPayoutSessionResSchema,
  OpenPayoutAccountResSchema,
  SetPayoutScheduleBodySchema,
  SetPayoutScheduleResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/payouts.routes.schema';

/**
 * Mounted at the root, with full paths (ADR 16): a host opens and reads their own payout account, lists their payouts (ADR 37), and
 * chooses and reads how they are paid (ADR 49).
 */
export const payoutRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPayoutAccountController({ module: paymentsModule });
  const payouts = new FastifyPayoutsController({ module: paymentsModule });
  const schedules = new FastifyPayoutScheduleController({ module: paymentsModule });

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
    '/hosts/me/payout-account/session',
    { schema: { tags: ['payments'], response: GetPayoutSessionResSchema } },
    controller.session.bind(controller),
  );

  fastify.get(
    '/hosts/me/payouts',
    { schema: { tags: ['payments'], response: GetMyPayoutsResSchema } },
    payouts.list.bind(payouts),
  );

  fastify.put(
    '/hosts/me/payout-schedule',
    { schema: { tags: ['payments'], body: SetPayoutScheduleBodySchema, response: SetPayoutScheduleResSchema } },
    schedules.setSchedule.bind(schedules),
  );

  fastify.get(
    '/hosts/me/payout-schedule',
    { schema: { tags: ['payments'], response: GetPayoutScheduleResSchema } },
    schedules.readSchedule.bind(schedules),
  );

  done();
};
