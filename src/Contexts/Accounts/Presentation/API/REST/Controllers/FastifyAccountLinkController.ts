import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { LinkSubjectCommandEvent } from '@Contexts/Accounts/Application/Commands/LinkSubject/LinkSubjectCommandEvent';
import { UnlinkSubjectCommandEvent } from '@Contexts/Accounts/Application/Commands/UnlinkSubject/UnlinkSubjectCommandEvent';
import { GetMyLinksQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyLinks/GetMyLinksQueryHandler';

/** The links between the authorization server's subjects and the accounts (ADR 103): made with a token as the proof, read and removed by the account. */
export class FastifyAccountLinkController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /**
   * Answered at once, since the client holds the token and wants to know whom it calls as: `201 { id, accountId }`, or the
   * refusal named by its rule, 401 for a subject nobody answers to, 403 for an account that has not verified its email.
   */
  async link(req: FastifyRequest<{ Body: { token: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(LinkSubjectCommandEvent.set({ token: req.body.token }), { status: 201 });
  }

  async unlink(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(UnlinkSubjectCommandEvent.set({ linkId: req.params.id }));
  }

  async getMyLinks(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyLinksQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) return reply.code(403).send({ message: result.error.message });
    return result.data;
  }
}
