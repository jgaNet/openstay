import type { FastifyInstance } from 'fastify';
import { answerErrors } from '../errors';
import { Notices } from '../notices/notices';
import { Accounts } from './accounts';
import { requireAccount } from './routes';
import { EmailVerifications } from './email-verification';

/**
 * The email verification routes (request 76). A signed-in account asks for a code, gives it back to verify its email, and changes
 * its email. Each acts on the account itself only. Anyone signed out is refused (401) before the body is read. A refusal changes nothing.
 */
export async function emailRoutes(
  app: FastifyInstance,
  { accounts, verifications, notices }: { accounts: Accounts; verifications: EmailVerifications; notices: Notices },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);

  app.post('/accounts/me/email/verify-request', { preValidation: signedIn }, async (request, reply) => {
    const notice = await verifications.requestCode(request.account!.id);
    if (notice !== undefined) {
      await notices.deliver(notice);
    }
    return reply.code(202).send({});
  });

  app.post<{ Body: { code: string } }>(
    '/accounts/me/email/verify',
    {
      schema: {
        body: {
          type: 'object',
          required: ['code'],
          properties: { code: { type: 'string' } },
        },
      },
      preValidation: signedIn,
    },
    async (request, reply) => {
      await verifications.verify(request.account!.id, request.body.code);
      return reply.code(200).send({ emailVerified: true });
    },
  );

  app.put<{ Body: { email: string } }>(
    '/accounts/me/email',
    {
      schema: {
        body: {
          type: 'object',
          required: ['email'],
          properties: { email: { type: 'string' } },
        },
      },
      preValidation: signedIn,
    },
    async (request, reply) => {
      const { id, roles } = request.account!;
      const changed = await verifications.changeEmail(id, request.body.email);
      return reply.code(200).send({ id, roles, ...changed });
    },
  );
}
