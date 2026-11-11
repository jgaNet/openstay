import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { Administrators } from '../accounts/administrators';
import { requireAccount, requireAdministrator } from '../accounts/routes';
import { answerErrors } from '../errors';
import { AccountFlags } from './flags';

/**
 * The flags route (request 68): an administrator reads every flag, the newest first. Anyone signed out is refused (401), and anyone
 * else is refused (403).
 */
export async function flagRoutes(
  app: FastifyInstance,
  { accounts, administrators, flags }: { accounts: Accounts; administrators: Administrators; flags: AccountFlags },
) {
  app.setErrorHandler(answerErrors);

  const administrator = [requireAccount(accounts), requireAdministrator(administrators)];

  app.get('/admin/flags', { preValidation: administrator }, async (_request, reply) =>
    reply.code(200).send(await flags.list()),
  );
}
