import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { Reconciler } from './reconciliation';

const dateSchema = {
  type: 'object',
  required: ['date'],
  properties: { date: { type: 'string' } },
} as const;

/** The reconciliation route. Only a signed-in administrator uses it: anyone else is refused (403) and learns nothing of the day. */
export async function reconciliationRoutes(
  app: FastifyInstance,
  {
    accounts,
    administrators,
    reconciler,
  }: { accounts: Accounts; administrators: Administrators; reconciler: Reconciler },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.get<{ Querystring: { date: string } }>(
    '/admin/reconciliation',
    { schema: { querystring: dateSchema }, preValidation: administrator },
    async (request, reply) => {
      return reply.code(200).send(await reconciler.reconcile(request.query.date));
    },
  );
}
