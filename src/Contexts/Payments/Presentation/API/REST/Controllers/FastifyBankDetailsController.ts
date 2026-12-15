import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { ApplyBankDetailsProposalCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyBankDetailsProposal/ApplyBankDetailsProposalCommandEvent';
import { ProposeBankDetailsCommandEvent } from '@Contexts/Payments/Application/Commands/ProposeBankDetails/ProposeBankDetailsCommandEvent';
import { SetBankDetailsCommandEvent } from '@Contexts/Payments/Application/Commands/SetBankDetails/SetBankDetailsCommandEvent';
import { GetBankDetailsProposalQueryHandler } from '@Contexts/Payments/Application/Queries/GetBankDetailsProposal/GetBankDetailsProposalQueryHandler';
import { GetBankDetailsQueryHandler } from '@Contexts/Payments/Application/Queries/GetBankDetails/GetBankDetailsQueryHandler';
import { GetPaymentInstructionsQueryHandler } from '@Contexts/Payments/Application/Queries/GetPaymentInstructions/GetPaymentInstructionsQueryHandler';

/** A host's bank details, and the payment instructions a traveller reads from them, over HTTP (ADR 72). */
export class FastifyBankDetailsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /**
   * Accepted at once; whether the IBAN and the holder are allowed, whether the caller is a host, and whether the password is theirs
   * (ADR 156), is the operation's to say.
   */
  async set(req: FastifyRequest<{ Body: { iban: string; holder: string; password: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      SetBankDetailsCommandEvent.set({ iban: req.body.iban, holder: req.body.holder, password: req.body.password }),
    );
  }

  /** Accepted at once; the proposal's id is the operation's result. Whether the values are allowed is the operation's to say (ADR 100). */
  async propose(req: FastifyRequest<{ Body: { iban: string; holder: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(ProposeBankDetailsCommandEvent.set({ iban: req.body.iban, holder: req.body.holder }));
  }

  /** The host who made the proposal reads it, in clear, with the digest an approval binds to; to anyone else it is a 404. */
  async proposal(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetBankDetailsProposalQueryHandler)
      .handle({ proposalId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  /**
   * Accepted at once. The body is `{ password }`, the account's current password (ADR 156), or, from a channel that requires an
   * approval, `{ approvalId }` (ADR 100). Its shape is checked here, since a body schema cannot say "one or the other": a body with
   * neither, or with a field that is not a string, is a 400. Whether the password is the account's is the operation's to say.
   */
  async apply(req: FastifyRequest<{ Params: { id: string }; Body?: unknown }>, reply: FastifyReply) {
    const proof = proofOf(req.body);
    if (proof === INVALID) {
      return reply
        .code(400)
        .send({ message: 'The body is { password: string }, or { approvalId: string } once approved' });
    }
    return reply.acceptCommand(ApplyBankDetailsProposalCommandEvent.set({ proposalId: req.params.id, ...proof }));
  }

  async read(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetBankDetailsQueryHandler).handle(undefined, req.executionContext);
    return this.#answer(result, reply);
  }

  async instructions(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetPaymentInstructionsQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  /**
   * What is not there for the caller is 404; a caller who is not a host, and a traveller whose booking's listing is not verified
   * (DirectTransferNotOffered), is 403: a signed-in caller the rule refuses, named by the rule.
   */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status =
        result.error.type === 'NotFound'
          ? 404
          : result.error.type === 'NotAHost' || result.error.type === 'DirectTransferNotOffered'
            ? 403
            : 400;
      return reply.code(status).send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }
}

/** The proof an application carries (ADR 100, ADR 156): an approval's id, or the account's password; INVALID for anything else. */
const INVALID = Symbol('invalid body');
function proofOf(body: unknown): { approvalId: string } | { password: string } | typeof INVALID {
  if (body === undefined || body === null || typeof body !== 'object') return INVALID;
  const { approvalId, password } = body as { approvalId?: unknown; password?: unknown };
  if (approvalId !== undefined) return typeof approvalId === 'string' ? { approvalId } : INVALID;
  if (password !== undefined) return typeof password === 'string' ? { password } : INVALID;
  return INVALID;
}
