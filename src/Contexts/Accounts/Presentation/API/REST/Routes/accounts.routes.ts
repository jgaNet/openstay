import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { ITokens } from '@Contexts/Accounts/Application/Ports/ITokens';
import {
  AcceptTermsBodySchema,
  CurrentTermsResSchema,
  PublishTermsBodySchema,
  TermsParamsSchema,
  TermsResSchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/terms.routes.schema';
import { SignInAttempts } from '@Contexts/Accounts/Presentation/SignInAttempts';
import { FastifyAccountController } from '@Contexts/Accounts/Presentation/API/REST/Controllers/FastifyAccountController';
import {
  AdminAccountParamsSchema,
  AdminCommandResSchema,
  GetAccountResSchema,
  ReinstateAccountBodySchema,
  SuspendAccountBodySchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/admin-accounts.routes.schema';
import {
  ConfirmTwoFactorBodySchema,
  ConfirmTwoFactorResSchema,
  DisableTwoFactorBodySchema,
  DisableTwoFactorResSchema,
  StartTwoFactorResSchema,
  ChangeEmailBodySchema,
  ChangeEmailResSchema,
  EndSessionsResSchema,
  CloseAccountResSchema,
  EmailCommandResSchema,
  ExportMyDataResSchema,
  GetMyAccountResSchema,
  SetLanguageBodySchema,
  SignInBodySchema,
  SignInResSchema,
  SignUpBodySchema,
  SignUpResSchema,
  VerifyEmailBodySchema,
  PasswordCommandResSchema,
  RequestPasswordResetBodySchema,
  ReplaceTemporaryPasswordBodySchema,
  ResetPasswordBodySchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/accounts.routes.schema';

/** Mounted from the root, with full paths, as Listings' and Booking's are (ADR 16, ADR 26). */
export const accountRoutes = function (
  fastify: FastifyInstance,
  { accountsModule, tokens, attempts }: { accountsModule: Module; tokens: ITokens; attempts: SignInAttempts },
  done: () => void,
) {
  const controller = new FastifyAccountController({ module: accountsModule, tokens, attempts });

  fastify.post(
    '/accounts',
    { schema: { tags: ['accounts'], body: SignUpBodySchema, response: SignUpResSchema } },
    controller.signUp.bind(controller),
  );

  fastify.post(
    '/accounts/login',
    { schema: { tags: ['accounts'], body: SignInBodySchema, response: SignInResSchema } },
    controller.signIn.bind(controller),
  );

  fastify.post(
    '/accounts/password/reset-request',
    { schema: { tags: ['accounts'], body: RequestPasswordResetBodySchema, response: PasswordCommandResSchema } },
    controller.requestPasswordReset.bind(controller),
  );

  fastify.post(
    '/accounts/password/replace-temporary',
    { schema: { tags: ['accounts'], body: ReplaceTemporaryPasswordBodySchema, response: PasswordCommandResSchema } },
    controller.replaceTemporaryPassword.bind(controller),
  );
  fastify.post(
    '/accounts/password/reset',
    { schema: { tags: ['accounts'], body: ResetPasswordBodySchema, response: PasswordCommandResSchema } },
    controller.resetPassword.bind(controller),
  );

  fastify.get(
    '/accounts/me',
    { schema: { tags: ['accounts'], response: GetMyAccountResSchema } },
    controller.getMyAccount.bind(controller),
  );

  fastify.get(
    '/accounts/me/export',
    { schema: { tags: ['accounts'], response: ExportMyDataResSchema } },
    controller.exportMyData.bind(controller),
  );

  fastify.post(
    '/accounts/me/close',
    { schema: { tags: ['accounts'], response: CloseAccountResSchema } },
    controller.closeMyAccount.bind(controller),
  );

  fastify.post(
    '/accounts/me/email/verify-request',
    { schema: { tags: ['accounts'], response: EmailCommandResSchema } },
    controller.requestEmailVerification.bind(controller),
  );

  fastify.post(
    '/accounts/me/email/verify',
    { schema: { tags: ['accounts'], body: VerifyEmailBodySchema, response: EmailCommandResSchema } },
    controller.verifyEmail.bind(controller),
  );

  fastify.post(
    '/accounts/me/2fa',
    { schema: { tags: ['accounts'], response: StartTwoFactorResSchema } },
    controller.startTwoFactor.bind(controller),
  );

  fastify.post(
    '/accounts/me/2fa/confirm',
    { schema: { tags: ['accounts'], body: ConfirmTwoFactorBodySchema, response: ConfirmTwoFactorResSchema } },
    controller.confirmTwoFactor.bind(controller),
  );

  fastify.post(
    '/accounts/me/2fa/disable',
    { schema: { tags: ['accounts'], body: DisableTwoFactorBodySchema, response: DisableTwoFactorResSchema } },
    controller.disableTwoFactor.bind(controller),
  );

  fastify.put(
    '/accounts/me/language',
    { schema: { tags: ['accounts'], body: SetLanguageBodySchema, response: EmailCommandResSchema } },
    controller.setLanguage.bind(controller),
  );

  fastify.put(
    '/accounts/me/email',
    { schema: { tags: ['accounts'], body: ChangeEmailBodySchema, response: ChangeEmailResSchema } },
    controller.changeEmail.bind(controller),
  );

  fastify.post(
    '/accounts/me/sessions/end',
    { schema: { tags: ['accounts'], response: EndSessionsResSchema } },
    controller.endSessions.bind(controller),
  );

  fastify.post(
    '/admin/accounts/:id/suspend',
    {
      schema: {
        tags: ['accounts'],
        params: AdminAccountParamsSchema,
        body: SuspendAccountBodySchema,
        response: AdminCommandResSchema,
      },
    },
    controller.suspend.bind(controller),
  );

  fastify.post(
    '/admin/accounts/:id/reinstate',
    {
      schema: {
        tags: ['accounts'],
        params: AdminAccountParamsSchema,
        body: ReinstateAccountBodySchema,
        response: AdminCommandResSchema,
      },
    },
    controller.reinstate.bind(controller),
  );

  fastify.post(
    '/admin/accounts/:id/mark-as-demo',
    { schema: { tags: ['accounts'], params: AdminAccountParamsSchema, response: AdminCommandResSchema } },
    controller.markAsDemo.bind(controller),
  );

  fastify.post(
    '/admin/accounts/:id/unmark-as-demo',
    { schema: { tags: ['accounts'], params: AdminAccountParamsSchema, response: AdminCommandResSchema } },
    controller.unmarkAsDemo.bind(controller),
  );

  fastify.post(
    '/admin/accounts/:id/mark-as-tester',
    { schema: { tags: ['accounts'], params: AdminAccountParamsSchema, response: AdminCommandResSchema } },
    controller.markAsTester.bind(controller),
  );

  fastify.post(
    '/admin/accounts/:id/unmark-as-tester',
    { schema: { tags: ['accounts'], params: AdminAccountParamsSchema, response: AdminCommandResSchema } },
    controller.unmarkAsTester.bind(controller),
  );

  fastify.get(
    '/admin/accounts/:id',
    { schema: { tags: ['accounts'], params: AdminAccountParamsSchema, response: GetAccountResSchema } },
    controller.getAccount.bind(controller),
  );

  fastify.post(
    '/admin/terms',
    {
      schema: {
        tags: ['terms'],
        description:
          'An administrator publishes a version of the terms, taking effect at effectiveAt: at once for the first, at least 15 days ' +
          'after its publication for any other, when every open account is told (terms, article 4.2). An important change for the ' +
          'professional hosts is announced 30 days ahead: the administrator gives that date.',
        body: PublishTermsBodySchema,
        response: AdminCommandResSchema,
      },
    },
    controller.publishTerms.bind(controller),
  );

  fastify.get(
    '/terms',
    { schema: { tags: ['terms'], response: CurrentTermsResSchema } },
    controller.getCurrentTerms.bind(controller),
  );

  fastify.get(
    '/terms/:version',
    { schema: { tags: ['terms'], params: TermsParamsSchema, response: TermsResSchema } },
    controller.getTerms.bind(controller),
  );

  fastify.post(
    '/accounts/me/terms/accept',
    { schema: { tags: ['accounts'], body: AcceptTermsBodySchema, response: EmailCommandResSchema } },
    controller.acceptTerms.bind(controller),
  );

  done();
};
