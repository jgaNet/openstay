import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyConversationController } from '@Contexts/Messaging/Presentation/API/REST/Controllers/FastifyConversationController';
import {
  ActionResSchema,
  GetConversationResSchema,
  GetMyConversationsResSchema,
  SendMessageBodySchema,
  StartConversationBodySchema,
  UnreadMessagesResSchema,
} from '@Contexts/Messaging/Presentation/API/REST/Routes/conversation.routes.schema';

/** Mounted at the root: the conversations, each route writes its full path (ADR 16, ADR 54). */
export const conversationRoutes = function (
  fastify: FastifyInstance,
  { messagingModule }: { messagingModule: Module },
  done: () => void,
) {
  const controller = new FastifyConversationController({ module: messagingModule });

  fastify.post(
    '/conversations',
    { schema: { tags: ['conversations'], body: StartConversationBodySchema, response: ActionResSchema } },
    controller.start.bind(controller),
  );

  fastify.post(
    '/conversations/:id/messages',
    { schema: { tags: ['conversations'], body: SendMessageBodySchema, response: ActionResSchema } },
    controller.send.bind(controller),
  );

  fastify.post(
    '/conversations/:id/read',
    { schema: { tags: ['conversations'], response: ActionResSchema } },
    controller.read.bind(controller),
  );

  fastify.get(
    '/conversations/mine',
    { schema: { tags: ['conversations'], response: GetMyConversationsResSchema } },
    controller.mine.bind(controller),
  );

  fastify.get(
    '/conversations/unread',
    { schema: { tags: ['conversations'], response: UnreadMessagesResSchema } },
    controller.unread.bind(controller),
  );

  fastify.get(
    '/conversations/:id',
    { schema: { tags: ['conversations'], response: GetConversationResSchema } },
    controller.get.bind(controller),
  );

  done();
};
