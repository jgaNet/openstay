import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyAgentAccessController } from '@Contexts/Accounts/Presentation/API/REST/Controllers/FastifyAgentAccessController';
import {
  AcceptedResSchema,
  AgentAccessParamsSchema,
  GetMyAgentsResSchema,
  UseAgentAccessBodySchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/agent-accesses.routes.schema';

/** Mounted from the root, with full paths, as the account routes are (ADR 16). */
export const agentAccessRoutes = function (
  fastify: FastifyInstance,
  { accountsModule }: { accountsModule: Module },
  done: () => void,
) {
  const controller = new FastifyAgentAccessController({ module: accountsModule });

  fastify.post(
    '/accounts/me/agents',
    { schema: { tags: ['accounts'], body: UseAgentAccessBodySchema, response: AcceptedResSchema } },
    controller.use.bind(controller),
  );

  fastify.post(
    '/accounts/me/agents/consent',
    { schema: { tags: ['accounts'], body: UseAgentAccessBodySchema, response: AcceptedResSchema } },
    controller.consent.bind(controller),
  );

  fastify.get(
    '/accounts/me/agents',
    { schema: { tags: ['accounts'], response: GetMyAgentsResSchema } },
    controller.getMyAgents.bind(controller),
  );

  fastify.post(
    '/accounts/me/agents/:id/revoke',
    { schema: { tags: ['accounts'], params: AgentAccessParamsSchema, response: AcceptedResSchema } },
    controller.revoke.bind(controller),
  );

  done();
};
