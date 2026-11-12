import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { OperationsDashboard } from './dashboard';

/**
 * The operations dashboard route (request 99). Only a signed-in administrator reads it: anyone signed out is refused (401), and anyone
 * else (403). Reading it changes nothing and is no entry of the audit log.
 */
export async function operationsRoutes(
  app: FastifyInstance,
  {
    accounts,
    administrators,
    dashboard,
  }: { accounts: Accounts; administrators: Administrators; dashboard: OperationsDashboard },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.get('/admin/dashboard', { preValidation: administrator }, async (_request, reply) =>
    reply.code(200).send(await dashboard.counts()),
  );
}
