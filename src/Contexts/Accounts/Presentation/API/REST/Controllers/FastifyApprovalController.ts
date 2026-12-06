import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { RequestApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/RequestApproval/RequestApprovalCommandEvent';
import { GrantApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/GrantApproval/GrantApprovalCommandEvent';
import { RefuseApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/RefuseApproval/RefuseApprovalCommandEvent';
import { RetryApprovalCommandEvent } from '@Contexts/Accounts/Application/Commands/RetryApproval/RetryApprovalCommandEvent';
import { GetMyApprovalsQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyApprovals/GetMyApprovalsQueryHandler';
import { GetApprovalQueryHandler } from '@Contexts/Accounts/Application/Queries/GetApproval/GetApprovalQueryHandler';

const AUTHENTICATION_REQUIRED = { error: 'NotAllowed', message: 'Authentication required' };

/**
 * The approvals of an account (ADR 100, ADR 119): asked by whoever prepares an intention, read, granted, refused or tried again by
 * the person.
 */
export class FastifyApprovalController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Answered at once, since the asker wants the id and the page to hand the person: `201 { id, approveUrl, expiresAt, status }`. */
  async request(
    req: FastifyRequest<{
      Body: {
        operation: string;
        intentionId: string;
        digest: string;
        expiresAt: string;
        arguments?: Record<string, unknown>;
      };
    }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(RequestApprovalCommandEvent.set(req.body), { status: 201 });
  }

  async grant(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(GrantApprovalCommandEvent.set({ approvalId: req.params.id }));
  }

  async refuse(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(RefuseApprovalCommandEvent.set({ approvalId: req.params.id }));
  }

  async retry(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(RetryApprovalCommandEvent.set({ approvalId: req.params.id }));
  }

  async getMyApprovals(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyApprovalsQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) return reply.code(403).send({ message: result.error.message });
    return result.data;
  }

  /** One approval of the caller's (ADR 119): another account's, or none, is a 404. */
  async getApproval(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send(AUTHENTICATION_REQUIRED);

    const result = await this.#module
      .getQuery(GetApprovalQueryHandler)
      .handle({ approvalId: req.params.id }, req.executionContext);
    if (result.isFailure()) {
      const type = (result.error as { type?: string }).type ?? 'NotFound';
      if (type === 'NotFound') return reply.code(404).send({ error: 'NotFound', message: 'No such approval' });
      return reply.code(403).send({ error: type, message: (result.error as { message?: string }).message ?? '' });
    }
    return result.data;
  }
}
