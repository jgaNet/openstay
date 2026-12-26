import { FastifyReply, FastifyRequest } from 'fastify';

import { awaitOperation, Module, OperationStatus } from '@Architecture/Application';
import { Exception } from '@Architecture/Domain';

import { SignInCommandEvent } from '@Contexts/Accounts/Application/Commands/SignIn/SignInCommandEvent';
import { SignInRefused } from '@Contexts/Accounts/Application/Commands/SignIn/SignInCommandHandler';
import { StartTwoFactorCommandEvent } from '@Contexts/Accounts/Application/Commands/StartTwoFactor/StartTwoFactorCommandEvent';
import { ConfirmTwoFactorCommandEvent } from '@Contexts/Accounts/Application/Commands/ConfirmTwoFactor/ConfirmTwoFactorCommandEvent';
import { DisableTwoFactorCommandEvent } from '@Contexts/Accounts/Application/Commands/DisableTwoFactor/DisableTwoFactorCommandEvent';
import { ITokens } from '@Contexts/Accounts/Application/Ports/ITokens';
import { TwoFactorRequired } from '@Contexts/Accounts/Domain/Account/TwoFactorExceptions';
import { SignInAttempts } from '@Contexts/Accounts/Presentation/SignInAttempts';
import { SignUpCommandEvent } from '@Contexts/Accounts/Application/Commands/SignUp/SignUpCommandEvent';
import { CloseAccountCommandEvent } from '@Contexts/Accounts/Application/Commands/CloseAccount/CloseAccountCommandEvent';
import { EndSessionsCommandEvent } from '@Contexts/Accounts/Application/Commands/EndSessions/EndSessionsCommandEvent';
import { SuspendAccountCommandEvent } from '@Contexts/Accounts/Application/Commands/SuspendAccount/SuspendAccountCommandEvent';
import { MarkAccountAsDemoCommandEvent } from '@Contexts/Accounts/Application/Commands/MarkAccountAsDemo/MarkAccountAsDemoCommandEvent';
import { UnmarkAccountAsDemoCommandEvent } from '@Contexts/Accounts/Application/Commands/UnmarkAccountAsDemo/UnmarkAccountAsDemoCommandEvent';
import { MarkAccountAsTesterCommandEvent } from '@Contexts/Accounts/Application/Commands/MarkAccountAsTester/MarkAccountAsTesterCommandEvent';
import { UnmarkAccountAsTesterCommandEvent } from '@Contexts/Accounts/Application/Commands/UnmarkAccountAsTester/UnmarkAccountAsTesterCommandEvent';
import { RequestEmailVerificationCommandEvent } from '@Contexts/Accounts/Application/Commands/RequestEmailVerification/RequestEmailVerificationCommandEvent';
import { VerifyEmailCommandEvent } from '@Contexts/Accounts/Application/Commands/VerifyEmail/VerifyEmailCommandEvent';
import { ChangeEmailCommandEvent } from '@Contexts/Accounts/Application/Commands/ChangeEmail/ChangeEmailCommandEvent';
import { RequestPasswordResetCommandEvent } from '@Contexts/Accounts/Application/Commands/RequestPasswordReset/RequestPasswordResetCommandEvent';
import { ReplaceTemporaryPasswordCommandEvent } from '@Contexts/Accounts/Application/Commands/ReplaceTemporaryPassword/ReplaceTemporaryPasswordCommandEvent';
import { ResetPasswordCommandEvent } from '@Contexts/Accounts/Application/Commands/ResetPassword/ResetPasswordCommandEvent';
import { SetLanguageCommandEvent } from '@Contexts/Accounts/Application/Commands/SetLanguage/SetLanguageCommandEvent';
import { ReinstateAccountCommandEvent } from '@Contexts/Accounts/Application/Commands/ReinstateAccount/ReinstateAccountCommandEvent';
import { PublishTermsCommandEvent } from '@Contexts/Accounts/Application/Commands/PublishTerms/PublishTermsCommandEvent';
import { AcceptTermsCommandEvent } from '@Contexts/Accounts/Application/Commands/AcceptTerms/AcceptTermsCommandEvent';
import { GetCurrentTermsQueryHandler } from '@Contexts/Accounts/Application/Queries/GetCurrentTerms/GetCurrentTermsQueryHandler';
import { GetTermsQueryHandler } from '@Contexts/Accounts/Application/Queries/GetTerms/GetTermsQueryHandler';
import { GetAccountQueryHandler } from '@Contexts/Accounts/Application/Queries/GetAccount/GetAccountQueryHandler';
import { ExportMyDataQueryHandler } from '@Contexts/Accounts/Application/Queries/ExportMyData/ExportMyDataQueryHandler';
import { GetMyAccountQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyAccount/GetMyAccountQueryHandler';

/** What signing in answers: the account the token is issued to, and the session epoch it is issued at (ADR 68). */
interface SignedInAccount {
  accountId: string;
  sessionEpoch: number;
}

export class FastifyAccountController {
  #module: Module;
  #tokens: ITokens;
  #attempts: SignInAttempts;

  constructor({ module, tokens, attempts }: { module: Module; tokens: ITokens; attempts: SignInAttempts }) {
    this.#module = module;
    this.#tokens = tokens;
    this.#attempts = attempts;
  }

  /** Accepted at once; the new account's id is the operation's result. The language is `en` when it is left out (feature 86). */
  async signUp(
    req: FastifyRequest<{ Body: { email: string; password: string; roles: string[]; language?: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(SignUpCommandEvent.set(req.body));
  }

  /**
   * Signing in is a command anyone may send (request 77), answered here at once. The operation keeps the account and its session epoch,
   * never the token: the token is issued here. A wrong password is `401 { error, message }`; a missing or wrong second proof is
   * `401 { twoFactorRequired: true }`, and no token either way. Past the deadline the answer is the operation, as a command's is.
   * Held against guessing (ADR 137): a wrong password counts against the email, and so does a second proof that does not prove
   * the sign-in; past the limit the email is answered as a wrong password, before anything is checked.
   */
  async signIn(
    req: FastifyRequest<{ Body: { email: string; password: string; code?: string; recoveryCode?: string } }>,
    reply: FastifyReply,
  ) {
    const { email, password, code, recoveryCode } = req.body;
    if (!(await this.#attempts.allowed(email))) {
      const refused = new SignInRefused();
      return reply.code(401).send({ error: refused.type, message: refused.message });
    }
    const operation = await awaitOperation(
      req.executionContext.eventBus.publish(
        SignInCommandEvent.set({ email, password, code, recoveryCode }),
        req.executionContext,
      ),
    );

    if (operation.status === OperationStatus.SUCCESS && operation.result?.isSuccess()) {
      const signedIn = operation.result.data as SignedInAccount;
      await this.#attempts.succeeded(email);
      return { token: await this.#tokens.issue(signedIn.accountId, signedIn.sessionEpoch) };
    }
    if (operation.status === OperationStatus.ERROR && operation.result?.isFailure()) {
      const error = operation.result.error;
      // The password was right: asked for the second proof alone, nothing is counted; a proof given that does not prove it is.
      if (error instanceof TwoFactorRequired) {
        if (code !== undefined || recoveryCode !== undefined) await this.#attempts.failed(email);
        return reply.code(401).send({ twoFactorRequired: true });
      }
      if (error instanceof SignInRefused) {
        await this.#attempts.failed(email);
        return reply.code(401).send({ error: error.type, message: error.message });
      }
      if (!Exception.isException(error)) return reply.code(500).send({ message: 'The command failed' });
      return reply.code(422).send({ error: error.type, message: error.message });
    }
    return reply.code(202).send({ operationId: operation.id });
  }

  /** Answered at once: the signed-in account's new secret, `{ secret }`; the account is not protected until it confirms it (request 77). */
  async startTwoFactor(_: FastifyRequest, reply: FastifyReply) {
    return reply.awaitCommand(StartTwoFactorCommandEvent.set({}));
  }

  /**
   * Answered at once with the ten recovery codes and the caller's new token, `{ recoveryCodes, token }`: the code confirms the pending
   * secret (request 77), and every other session ends (ADR 155). The token is issued here from the operation's result, never kept in it.
   */
  async confirmTwoFactor(req: FastifyRequest<{ Body: { code: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(ConfirmTwoFactorCommandEvent.set({ code: req.body.code }), {
      present: async result => {
        const confirmed = result as SignedInAccount & { recoveryCodes: string[] };
        return {
          recoveryCodes: confirmed.recoveryCodes,
          token: await this.#tokens.issue(confirmed.accountId, confirmed.sessionEpoch),
        };
      },
    });
  }

  /**
   * Answered at once with the caller's new token, `{ token }`: two-factor sign-in is off, with the password and a code or an unused
   * recovery code (request 77, ADR 155), and every other session ends.
   */
  async disableTwoFactor(
    req: FastifyRequest<{ Body: { password: string; code?: string; recoveryCode?: string } }>,
    reply: FastifyReply,
  ) {
    const { password, code, recoveryCode } = req.body;
    return reply.awaitCommand(DisableTwoFactorCommandEvent.set({ password, code, recoveryCode }), {
      present: async result => this.#renewed(result),
    });
  }

  /** The caller's new token, `{ token }`, after a command that ended every session of the account but the caller's (ADR 155). */
  async #renewed(result: unknown): Promise<{ token: string }> {
    const { accountId, sessionEpoch } = result as SignedInAccount;
    return { token: await this.#tokens.issue(accountId, sessionEpoch) };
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

  /**
   * Accepted at once, from anyone: a link to set a new password is sent to the email's account, if there is one that can sign in
   * (ADR 128). The operation succeeds the same way whether there is one or not.
   */
  async requestPasswordReset(req: FastifyRequest<{ Body: { email: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(RequestPasswordResetCommandEvent.set({ email: req.body.email }));
  }

  /** Accepted at once, from anyone: the new password, set through the link sent by email (ADR 128). */
  /** An invited account chooses its own password in place of the temporary one (ADR 237); answered 202 like a reset. */
  async replaceTemporaryPassword(
    req: FastifyRequest<{ Body: { email: string; temporaryPassword: string; password: string } }>,
    reply: FastifyReply,
  ) {
    const { email, temporaryPassword, password } = req.body;
    return reply.acceptCommand(ReplaceTemporaryPasswordCommandEvent.set({ email, temporaryPassword, password }));
  }

  async resetPassword(
    req: FastifyRequest<{ Body: { accountId: string; token: string; password: string } }>,
    reply: FastifyReply,
  ) {
    const { accountId, token, password } = req.body;
    return reply.acceptCommand(ResetPasswordCommandEvent.set({ accountId, token, password }));
  }

  /** Accepted at once: the signed-in account sets the language it reads its notices in (feature 86). */
  async setLanguage(req: FastifyRequest<{ Body: { language: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(SetLanguageCommandEvent.set({ language: req.body.language }));
  }

  /**
   * Answered at once with the caller's new token, `{ token }`: the signed-in account changes its email, with its password and, with
   * two-factor sign-in on, a code (ADR 155). The new address is not verified (request 76), the old one is told, and every other
   * session ends; a refusal is its rule, by name.
   */
  async changeEmail(
    req: FastifyRequest<{ Body: { email: string; password: string; code?: string; recoveryCode?: string } }>,
    reply: FastifyReply,
  ) {
    const { email, password, code, recoveryCode } = req.body;
    return reply.awaitCommand(ChangeEmailCommandEvent.set({ email, password, code, recoveryCode }), {
      present: async result => this.#renewed(result),
    });
  }

  /**
   * Answered at once, 200 with no body: every session of the account ends, the caller's too (ADR 155); the person signs in again.
   */
  async endSessions(_: FastifyRequest, reply: FastifyReply) {
    return reply.awaitCommand(EndSessionsCommandEvent.set({}), { present: () => undefined });
  }

  /**
   * Answered at once: the account closes itself (request 50). A closed account's token is refused at once (ADR 155), so the
   * outcome could not be read later at the operation with it: the refusal is the rule's, by name, and a success answers 200.
   */
  async closeMyAccount(_: FastifyRequest, reply: FastifyReply) {
    return reply.awaitCommand(CloseAccountCommandEvent.set({}), { present: () => undefined });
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

  /** Accepted at once: an administrator marks a host's account as a demo account; anyone else is refused at once, as a 403. */
  async markAsDemo(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const refused = await this.#refusedAtOnce(req, req.params.id);
    if (refused) return reply.code(refused.status).send({ message: refused.message });
    return reply.acceptCommand(MarkAccountAsDemoCommandEvent.set({ accountId: req.params.id }));
  }

  /** Accepted at once: an administrator removes an account's demo mark; anyone else is refused at once, as a 403. */
  async unmarkAsDemo(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const refused = await this.#refusedAtOnce(req, req.params.id);
    if (refused) return reply.code(refused.status).send({ message: refused.message });
    return reply.acceptCommand(UnmarkAccountAsDemoCommandEvent.set({ accountId: req.params.id }));
  }

  /** Accepted at once: an administrator marks an account as a test account (ADR 212); anyone else is refused at once, as a 403. */
  async markAsTester(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const refused = await this.#refusedAtOnce(req, req.params.id);
    if (refused) return reply.code(refused.status).send({ message: refused.message });
    return reply.acceptCommand(MarkAccountAsTesterCommandEvent.set({ accountId: req.params.id }));
  }

  /** Accepted at once: an administrator removes an account's test mark; anyone else is refused at once, as a 403. */
  async unmarkAsTester(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const refused = await this.#refusedAtOnce(req, req.params.id);
    if (refused) return reply.code(refused.status).send({ message: refused.message });
    return reply.acceptCommand(UnmarkAccountAsTesterCommandEvent.set({ accountId: req.params.id }));
  }

  /**
   * Accepted at once: an administrator publishes a version of the terms, taking effect at `effectiveAt` or as early as the notice
   * allows (terms, article 4.2); anyone else is refused at once, as a 403 (request 98).
   */
  async publishTerms(
    req: FastifyRequest<{ Body: { version: string; text: string; effectiveAt?: string } }>,
    reply: FastifyReply,
  ) {
    const refused = await this.#refusedAtOnce(req, req.auth.subjectId ?? '');
    if (refused) return reply.code(refused.status).send({ message: refused.message });
    const { version, text, effectiveAt } = req.body;
    return reply.acceptCommand(
      PublishTermsCommandEvent.set({ version, text, ...(effectiveAt !== undefined ? { effectiveAt } : {}) }),
    );
  }

  /**
   * Accepted at once: the signed-in account accepts a version of the terms; only the one in force, or the next one announced, is
   * accepted (request 98).
   */
  async acceptTerms(req: FastifyRequest<{ Body: { version: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(AcceptTermsCommandEvent.set({ version: req.body.version }));
  }

  /** Anyone reads the version of the terms in force and the next one announced; 404 while none is in force (request 98). */
  async getCurrentTerms(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetCurrentTermsQueryHandler).handle(undefined, req.executionContext);
    return result.isSuccess() ? result.data : reply.code(404).send({ message: result.error.message });
  }

  /** Anyone reads a version of the terms by its name; 404 when there is none (request 98). */
  async getTerms(req: FastifyRequest<{ Params: { version: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetTermsQueryHandler)
      .handle({ version: req.params.version }, req.executionContext);
    return result.isSuccess() ? result.data : reply.code(404).send({ message: result.error.message });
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
