import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyNoticePreferencesController } from '@Contexts/Notifications/Presentation/API/REST/Controllers/FastifyNoticePreferencesController';
import {
  GetNoticePreferencesResSchema,
  SetNoticePreferencesBodySchema,
} from '@Contexts/Notifications/Presentation/API/REST/Routes/notice-preferences.routes.schema';

/** Mounted at the root, with the full path: a signed-in account's notice preferences (request 75). */
export const noticePreferenceRoutes = function (
  fastify: FastifyInstance,
  { notificationsModule }: { notificationsModule: Module },
  done: () => void,
) {
  const preferences = new FastifyNoticePreferencesController({ module: notificationsModule });

  fastify.put(
    '/accounts/me/notices',
    { schema: { tags: ['notifications'], body: SetNoticePreferencesBodySchema } },
    preferences.setMyNotices.bind(preferences),
  );

  fastify.get(
    '/accounts/me/notices',
    { schema: { tags: ['notifications'], response: GetNoticePreferencesResSchema } },
    preferences.getMyNotices.bind(preferences),
  );

  done();
};
