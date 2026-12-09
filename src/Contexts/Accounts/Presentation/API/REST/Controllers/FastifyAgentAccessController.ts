import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { UseAgentAccessCommandEvent } from '@Contexts/Accounts/Application/Commands/UseAgentAccess/UseAgentAccessCommandEvent';
import { ConsentAgentAccessCommandEvent } from '@Contexts/Accounts/Application/Commands/ConsentAgentAccess/ConsentAgentAccessCommandEvent';
import { RevokeAgentAccessCommandEvent } from '@Contexts/Accounts/Application/Commands/RevokeAgentAccess/RevokeAgentAccessCommandEvent';
import { GetMyAgentsQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyAgents/GetMyAgentsQueryHandler';

/** The agents that act for an account (ADR 104): noted when they call, read by the account on its page, revoked by it. */
export class FastifyAgentAccessController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async use(
    req: FastifyRequest<{ Body: { clientId: string; clientName?: string; scopes: string[] } }>,
    reply: FastifyReply,
  ) {
    const { clientId, clientName, scopes } = req.body;
    return reply.acceptCommand(UseAgentAccessCommandEvent.set({ clientId, clientName: clientName ?? null, scopes }));
  }

  async consent(
    req: FastifyRequest<{ Body: { clientId: string; clientName?: string; scopes: string[] } }>,
    reply: FastifyReply,
  ) {
    const { clientId, clientName, scopes } = req.body;
    return reply.acceptCommand(
      ConsentAgentAccessCommandEvent.set({ clientId, clientName: clientName ?? null, scopes }),
    );
  }

  async revoke(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(RevokeAgentAccessCommandEvent.set({ accessId: req.params.id }));
  }

  async getMyAgents(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyAgentsQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) return reply.code(403).send({ message: result.error.message });
    return result.data;
  }
}
