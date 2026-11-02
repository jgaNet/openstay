import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount, requireRole } from '../accounts/routes';
import { answerErrors } from '../errors';
import type { Payouts } from './payouts';

/**
 * The payout routes. Only a signed-in host lists payouts, and reads only its own: the most recent first, each with its amount and
 * whether the provider has paid it (`pending` until then, `paid` after). A failed payout is not listed.
 */
export async function payoutRoutes(
  app: FastifyInstance,
  { accounts, payouts }: { accounts: Accounts; payouts: Payouts },
) {
  app.setErrorHandler(answerErrors);

  const host = [requireAccount(accounts), requireRole('host')];

  app.get('/hosts/me/payouts', { preValidation: host }, async (request, reply) => {
    return reply.code(200).send(payouts.listOf(request.account!.id));
  });
}
