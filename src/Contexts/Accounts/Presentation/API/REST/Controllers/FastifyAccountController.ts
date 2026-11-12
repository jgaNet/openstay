import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { SignUpCommandEvent } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandEvent';
import { CloseAccountCommandEvent } from '@Contexts/Accounts/Application/Commands/CloseAccount/CloseAccountCommandEvent';
import { SuspendAccountCommandEvent } from '@Contexts/Accounts/Application/Commands/SuspendAccount/SuspendAccountCommandEvent';
import { RequestEmailVerificationCommandEvent } from '@Contexts/Accounts/Application/Commands/RequestEmailVerification/RequestEmailVerificationCommandEvent';
import { VerifyEmailCommandEvent } from '@Contexts/Accounts/Application/Commands/VerifyEmail/VerifyEmailCommandEvent';
import { ChangeEmailCommandEvent } from '@Contexts/Accounts/Application/Commands/ChangeEmail/ChangeEmailCommandEvent';
import { ReinstateAccountCommandEvent } from '@Contexts/Accounts/Application/Commands/ReinstateAccount/ReinstateAccountCommandEvent';
import { GetAccountQueryHandler } from '@Contexts/Accounts/Application/Queries/GetAccount/GetAccountQueryHandler';
import { ExportMyDataQueryHandler } from '@Contexts/Accounts/Application/Queries/ExportMyData/ExportMyDataQueryHandler';
import { GetMyAccountQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyAccount/GetMyAccountQueryHandler';
import { SignInQueryHandler } from '@Contexts/Accounts/Application/Queries/SignIn/SignInQueryHandler';

export class FastifyAccountController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; the new account's id is the operation's result. */
  async signUp(
    req: FastifyRequest<{ Body: { email: string; password: string; roles: string[] } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(SignUpCommandEvent.set(req.body));
  }

  async signIn(req: FastifyRequest<{ Body: { email: string; password: string } }>, reply: FastifyReply) {
    const result = await this.#module.getQuery(SignInQueryHandler).handle(req.body, req.executionContext);

    if (result.isFailure()) return reply.code(401).send({ message: result.error.message });
    return result.data;
  }

  async getMyAccount(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyAccountQueryHandler).handle(undefined, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 403).send({ message: result.error.message });
    return result.data;
  }

  /** Accepted at once: the signed-in account asks for a code to verify its email; a notice sends it (request 76). */
  async requestEmailVerification(_: FastifyRequest, reply: FastifyReply) {
    return reply.acceptCommand(RequestEmailVerificationCommandEvent.set({}));
  }

  /** Accepted at once: the signed-in account gives back the code sent to its email (request 76). */
  async verifyEmail(req: FastifyRequest<{ Body: { code: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(VerifyEmailCommandEvent.set({ code: req.body.code }));
  }

  /** Accepted at once: the signed-in account changes its email; the new one is not verified (request 76). */
  async changeEmail(req: FastifyRequest<{ Body: { email: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(ChangeEmailCommandEvent.set({ email: req.body.email }));
  }

  /** Accepted at once: the account closes itself, and the outcome is followed at the operation (request 50). */
  async closeMyAccount(_: FastifyRequest, reply: FastifyReply) {
    return reply.acceptCommand(CloseAccountCommandEvent.set({}));
  }

  /** Accepted at once: an administrator suspends the account; anyone else is refused at once, as a 403 (request 66). */
  async suspend(req: FastifyRequest<{ Params: { id: string }; Body: { reason: string } }>, reply: FastifyReply) {
    const refused = await this.#refusedAtOnce(req, req.params.id);
    if (refused) return reply.code(refused.status).send({ message: refused.message });
    return reply.acceptCommand(SuspendAccountCommandEvent.set({ accountId: req.params.id, reason: req.body.reason }));
  }

  /** Accepted at once: an administrator reinstates the account; anyone else is refused at once, as a 403 (request 66). */
  async reinstate(req: FastifyRequest<{ Params: { id: string }; Body: { note: string } }>, reply: FastifyReply) {
    const refused = await this.#refusedAtOnce(req, req.params.id);
    if (refused) return reply.code(refused.status).send({ message: refused.message });
    return reply.acceptCommand(ReinstateAccountCommandEvent.set({ accountId: req.params.id, note: req.body.note }));
  }

  async getAccount(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const refused = await this.#refusedAtOnce(req, req.params.id);
    if (refused) return reply.code(refused.status).send({ message: refused.message });

    const result = await this.#module
      .getQuery(GetAccountQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    return result.isSuccess() ? result.data : reply.code(404).send({ message: result.error.message });
  }

  /**
   * Who may not reach an administrator's account route is refused here, before anything is published: 401 with no one signed in,
   * 403 for a caller who is no administrator (the query refuses it before it reads the account), 404 for an account not found. The
   * command's own guard says the same again, so a refusal here is never the only one.
   */
  async #refusedAtOnce(req: FastifyRequest, accountId: string): Promise<{ status: number; message: string } | null> {
    if (!req.auth.subjectId) return { status: 401, message: 'Authentication required' };

    const result = await this.#module.getQuery(GetAccountQueryHandler).handle({ id: accountId }, req.executionContext);
    if (result.isSuccess()) return null;
    return { status: result.error.type === 'NotFound' ? 404 : 403, message: result.error.message };
  }

  async exportMyData(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(ExportMyDataQueryHandler).handle({}, req.executionContext);

    if (result.isFailure())
      return reply.code(result.error.type === 'NotFound' ? 404 : 403).send({ message: result.error.message });
    return result.data;
  }
}
