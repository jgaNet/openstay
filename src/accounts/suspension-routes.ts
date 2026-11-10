import type { FastifyInstance } from 'fastify';
import { answerErrors } from '../errors';
import { Accounts } from './accounts';
import { Administrators } from './administrators';
import { requireAccount, requireAdministrator } from './routes';
import { AccountSuspensions, MAX_SUSPENSION_NOTE } from './suspension';

const idParams = { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } as const;

/** The administrators' routes on accounts (request 66): suspending, reinstating and reading one. */
export async function suspensionRoutes(
  app: FastifyInstance,
  {
    accounts,
    administrators,
    suspensions,
    afterChange,
  }: { accounts: Accounts; administrators: Administrators; suspensions: AccountSuspensions; afterChange: () => void },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.get<{ Params: { id: string } }>(
    '/admin/accounts/:id',
    { schema: { params: idParams }, preValidation: administrator },
    async (request, reply) => reply.code(200).send(await suspensions.get(request.params.id)),
  );

  app.post<{ Params: { id: string }; Body: { reason: string } }>(
    '/admin/accounts/:id/suspend',
    {
      schema: {
        params: idParams,
        body: {
          type: 'object',
          required: ['reason'],
          properties: { reason: { type: 'string', minLength: 1, maxLength: MAX_SUSPENSION_NOTE } },
        },
      },
      preValidation: administrator,
    },
    async (request, reply) => {
      const account = await suspensions.suspend(request.params.id, request.account!.id, request.body.reason);
      // The refunds the cancellations owe are asked of the provider now.
      afterChange();
      return reply.code(200).send(account);
    },
  );

  app.post<{ Params: { id: string }; Body: { note: string } }>(
    '/admin/accounts/:id/reinstate',
    {
      schema: {
        params: idParams,
        body: {
          type: 'object',
          required: ['note'],
          properties: { note: { type: 'string', minLength: 1, maxLength: MAX_SUSPENSION_NOTE } },
        },
      },
      preValidation: administrator,
    },
    async (request, reply) =>
      reply.code(200).send(await suspensions.reinstate(request.params.id, request.account!.id, request.body.note)),
  );
}
