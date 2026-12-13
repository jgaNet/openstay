import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyTeamConversationController } from '@Contexts/Messaging/Presentation/API/REST/Controllers/FastifyTeamConversationController';
import {
  CountAudienceQuerySchema,
  CountAudienceResSchema,
  GetMyTeamConversationResSchema,
  GetTeamConversationResSchema,
  GetTeamConversationsResSchema,
  MessageAccountsBodySchema,
  TeamActionResSchema,
  WriteToTeamBodySchema,
} from '@Contexts/Messaging/Presentation/API/REST/Routes/team.routes.schema';

/** Mounted at the root: the conversations with the Port Ouvert team, each route writes its full path (ADR 16, ADR 133). */
export const teamRoutes = function (
  fastify: FastifyInstance,
  { messagingModule }: { messagingModule: Module },
  done: () => void,
) {
  const controller = new FastifyTeamConversationController({ module: messagingModule });

  fastify.post(
    '/team-messages',
    { schema: { tags: ['team'], body: MessageAccountsBodySchema, response: TeamActionResSchema } },
    controller.messageAccounts.bind(controller),
  );

  fastify.get(
    '/team-messages/audience',
    { schema: { tags: ['team'], querystring: CountAudienceQuerySchema, response: CountAudienceResSchema } },
    controller.countAudience.bind(controller),
  );

  fastify.post(
    '/team-conversation/messages',
    { schema: { tags: ['team'], body: WriteToTeamBodySchema, response: TeamActionResSchema } },
    controller.writeToTeam.bind(controller),
  );

  fastify.get(
    '/team-conversation',
    { schema: { tags: ['team'], response: GetMyTeamConversationResSchema } },
    controller.myTeamConversation.bind(controller),
  );

  fastify.get(
    '/team-conversations',
    { schema: { tags: ['team'], response: GetTeamConversationsResSchema } },
    controller.teamConversations.bind(controller),
  );

  fastify.get(
    '/team-conversations/:id',
    { schema: { tags: ['team'], response: GetTeamConversationResSchema } },
    controller.teamConversation.bind(controller),
  );

  fastify.post(
    '/team-conversations/:id/read',
    { schema: { tags: ['team'], response: TeamActionResSchema } },
    controller.readTeamConversation.bind(controller),
  );

  done();
};
