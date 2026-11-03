import type { FastifyInstance } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import type { PayoutStore } from './payout-store';

/**
 * Registers the host's payout routes on `api`, which is already under the API prefix. A host lists their own payouts only,
 * the most recent first, each with its status: `failed` ones too. Nothing else changes them, as the provider's webhooks do.
 */
export function registerPayoutRoutes(api: FastifyInstance, payouts: PayoutStore, accounts: AccountStore): void {
  api.get('/hosts/me/payouts', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return reply.code(401).send({ error: 'a valid bearer token is required' });
    }
    if (!account.roles.includes('host')) {
      return reply.code(403).send({ error: 'only a host can do this' });
    }
    const found = await payouts.forHost(account.id);
    return reply.code(200).send(
      found.map(payout => ({
        id: payout.id,
        reference: payout.reference,
        bookingIds: payout.bookingIds,
        amount: payout.amount,
        status: payout.status,
        at: payout.createdAt,
      })),
    );
  });
}
