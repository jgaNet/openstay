import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount, requireRole } from '../accounts/routes';
import { answerErrors } from '../errors';
import type { Payouts } from './payouts';

/**
 * The payout routes. Only a signed-in host lists payouts, and reads only its own: the most recent first, each with its amount and
 * its status: `pending` until the provider has paid it, `paid` after, or `failed` when the provider could not pay it.
 */
export async function payoutRoutes(
  app: FastifyInstance,
  { accounts, payouts }: { accounts: Accounts; payouts: Payouts },
) {
  app.setErrorHandler(answerErrors);

  const host = [requireAccount(accounts), requireRole('host')];

  app.get('/hosts/me/payouts', { preValidation: host }, async (request, reply) => {
    return reply.code(200).send(await payouts.listOf(request.account!.id));
  });
}
