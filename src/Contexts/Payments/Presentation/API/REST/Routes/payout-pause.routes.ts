import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyPayoutPauseController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyPayoutPauseController';
import {
  PausePayoutsBodySchema,
  PayoutPauseResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/payout-pause.routes.schema';

/** Mounted at the root, with the full paths: an administrator pauses every payout, resumes them, and reads whether they are paused (feature 100). */
export const payoutPauseRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPayoutPauseController({ module: paymentsModule });

  fastify.post(
    '/admin/payouts/pause',
    { schema: { tags: ['payments'], body: PausePayoutsBodySchema, response: PayoutPauseResSchema } },
    controller.pause.bind(controller),
  );
  fastify.post(
    '/admin/payouts/resume',
    { schema: { tags: ['payments'], response: PayoutPauseResSchema } },
    controller.resume.bind(controller),
  );
  fastify.get(
    '/admin/payouts/status',
    { schema: { tags: ['payments'], response: PayoutPauseResSchema } },
    controller.status.bind(controller),
  );

  done();
};
