import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { signedInAccount } from '../accounts/authentication';
import type { Reconciliations } from './reconciliation';

export function registerAdminRoutes(
  server: FastifyInstance,
  accounts: Accounts,
  reconciliations: Reconciliations,
): void {
  // The day's movements of money, OpenStay's against the provider's, and how they agree. See `Reconciliations`.
  server.get('/admin/reconciliation', async (request, reply) => {
    const actor = await signedInAccount(accounts, request.headers.authorization, 'sign in to reconcile payments');
    return reply.code(200).send(await reconciliations.reconcile(actor, request.query as Record<string, unknown>));
  });
}
