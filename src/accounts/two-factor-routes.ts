import type { FastifyInstance } from 'fastify';
import { answerErrors } from '../errors';
import { Accounts } from './accounts';
import { requireAccount } from './routes';
import { TwoFactor } from './two-factor';

const codeBody = {
  type: 'object',
  required: ['code'],
  properties: { code: { type: 'string' } },
} as const;

const proofBody = {
  type: 'object',
  properties: { code: { type: 'string' }, recoveryCode: { type: 'string' } },
} as const;

/**
 * The two-factor sign-in routes (request 77). A signed-in account asks for a secret, confirms it with a code to turn two-factor sign-in
 * on, and turns it off again with a code or a recovery code. Each acts on the account itself only. Anyone signed out is refused (401)
 * before the body is read. A refusal changes nothing.
 */
export async function twoFactorRoutes(
  app: FastifyInstance,
  { accounts, twoFactor }: { accounts: Accounts; twoFactor: TwoFactor },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);

  app.post('/accounts/me/2fa', { preValidation: signedIn }, async (request, reply) => {
    const secret = await twoFactor.startSetup(request.account!.id);
    return reply.code(200).send({ secret });
  });

  app.post<{ Body: { code: string } }>(
    '/accounts/me/2fa/confirm',
    { schema: { body: codeBody }, preValidation: signedIn },
    async (request, reply) => {
      const recoveryCodes = await twoFactor.confirm(request.account!.id, request.body.code);
      return reply.code(200).send({ recoveryCodes });
    },
  );

  app.post<{ Body: { code?: string; recoveryCode?: string } }>(
    '/accounts/me/2fa/disable',
    { schema: { body: proofBody }, preValidation: signedIn },
    async (request, reply) => {
      await twoFactor.disable(request.account!.id, request.body ?? {});
      return reply.code(200).send({ twoFactor: false });
    },
  );
}
