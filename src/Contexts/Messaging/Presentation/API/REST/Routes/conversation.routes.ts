import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { AttachmentFile } from '@Contexts/Messaging/Domain/Conversation/AttachmentFile';
import { FastifyConversationController } from '@Contexts/Messaging/Presentation/API/REST/Controllers/FastifyConversationController';
import {
  ActionResSchema,
  GetConversationResSchema,
  GetMyConversationsResSchema,
  ReportMessageBodySchema,
  SendMessageBodySchema,
  StartConversationBodySchema,
  UnreadMessagesResSchema,
  UploadAttachmentQuerySchema,
  UploadAttachmentResSchema,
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

  fastify.post(
    '/messages/:id/report',
    { schema: { tags: ['conversations'], body: ReportMessageBodySchema, response: ActionResSchema } },
    controller.report.bind(controller),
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

  // An upload's body is the file itself. The parser is scoped to this plugin, as the webhook's is; the file is kept as bytes, and its
  // size is limited to the largest file the domain accepts, so a larger body is answered 413 before it is read.
  fastify.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, next) => {
    next(null, body);
  });

  fastify.post(
    '/conversations/:id/attachments',
    {
      bodyLimit: AttachmentFile.MAX_BYTES,
      schema: {
        tags: ['conversations'],
        querystring: UploadAttachmentQuerySchema,
        response: UploadAttachmentResSchema,
      },
    },
    controller.upload.bind(controller),
  );

  // A file's bytes, not JSON: no response schema, and its refusals are the same JSON as the other reads.
  fastify.get('/attachments/:id', controller.attachment.bind(controller));

  done();
};
