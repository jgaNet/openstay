import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { RequestApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/RequestApproval/RequestApprovalCommandEvent';
import { GrantApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/GrantApproval/GrantApprovalCommandEvent';
import { GetMyApprovalsQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyApprovals/GetMyApprovalsQueryHandler';

/** The approvals of an account (ADR 100): asked by whoever prepares an intention, read and granted by the person. */
export class FastifyApprovalController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Answered at once, since the asker wants the id and the page to hand the person: `201 { id, approveUrl, expiresAt }`. */
  async request(
    req: FastifyRequest<{ Body: { operation: string; intentionId: string; digest: string; expiresAt: string } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(RequestApprovalCommandEvent.set(req.body), { status: 201 });
  }

  async grant(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(GrantApprovalCommandEvent.set({ approvalId: req.params.id }));
  }

  async getMyApprovals(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyApprovalsQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) return reply.code(403).send({ message: result.error.message });
    return result.data;
  }
}
