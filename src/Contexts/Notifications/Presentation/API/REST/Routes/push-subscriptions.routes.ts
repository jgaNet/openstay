import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyPushSubscriptionController } from '@Contexts/Notifications/Presentation/API/REST/Controllers/FastifyPushSubscriptionController';
import {
  GetPushKeyResSchema,
  PushSubscriptionParamsSchema,
  SubscribeToPushBodySchema,
  SubscribeToPushResSchema,
  UnsubscribeFromPushResSchema,
} from '@Contexts/Notifications/Presentation/API/REST/Routes/push-subscriptions.routes.schema';

/** Mounted at the root, with full paths: the key a browser subscribes with, and the devices of the signed-in account (ADR 128). */
export const pushSubscriptionRoutes = function (
  fastify: FastifyInstance,
  { notificationsModule }: { notificationsModule: Module },
  done: () => void,
) {
  const controller = new FastifyPushSubscriptionController({ module: notificationsModule });

  fastify.get(
    '/push-subscriptions/key',
    { schema: { tags: ['notifications'], response: GetPushKeyResSchema } },
    controller.key.bind(controller),
  );

  fastify.post(
    '/accounts/me/push-subscriptions',
    { schema: { tags: ['notifications'], body: SubscribeToPushBodySchema, response: SubscribeToPushResSchema } },
    controller.subscribe.bind(controller),
  );

  fastify.delete(
    '/accounts/me/push-subscriptions/:id',
    {
      schema: { tags: ['notifications'], params: PushSubscriptionParamsSchema, response: UnsubscribeFromPushResSchema },
    },
    controller.unsubscribe.bind(controller),
  );

  done();
};
