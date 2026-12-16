import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyNotificationsController } from '@Contexts/Notifications/Presentation/API/REST/Controllers/FastifyNotificationsController';
import {
  GetMyNotificationsResSchema,
  MarkNotificationsReadBodySchema,
} from '@Contexts/Notifications/Presentation/API/REST/Routes/notifications.routes.schema';

/** Mounted at the root, with the full path: a signed-in account's notifications, and how far it has read them. */
export const notificationRoutes = function (
  fastify: FastifyInstance,
  { notificationsModule }: { notificationsModule: Module },
  done: () => void,
) {
  const notifications = new FastifyNotificationsController({ module: notificationsModule });

  fastify.get(
    '/accounts/me/notifications',
    { schema: { tags: ['notifications'], response: GetMyNotificationsResSchema } },
    notifications.mine.bind(notifications),
  );

  fastify.post(
    '/accounts/me/notifications/read',
    { schema: { tags: ['notifications'], body: MarkNotificationsReadBodySchema } },
    notifications.read.bind(notifications),
  );

  done();
};
