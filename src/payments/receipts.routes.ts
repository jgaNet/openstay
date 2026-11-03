import type { FastifyInstance } from 'fastify';
import type { AccountStore } from '../accounts/account-store';
import { accountOf } from '../accounts/authentication';
import type { ReceiptStore } from './receipt-store';

/**
 * Registers the receipt routes on `api`, which is already under the API prefix. An account lists the receipts of its own
 * bookings, the most recent first; an account with no bookings lists none.
 */
export function registerReceiptRoutes(api: FastifyInstance, receipts: ReceiptStore, accounts: AccountStore): void {
  api.get('/receipts/mine', async (request, reply) => {
    const account = await accountOf(accounts, request.headers.authorization);
    if (!account) {
      return reply.code(401).send({ error: 'a valid bearer token is required' });
    }
    const found = await receipts.forTraveller(account.id);
    return reply.code(200).send(
      found.map(receipt => ({
        number: receipt.number,
        kind: receipt.kind,
        bookingId: receipt.bookingId,
        amount: receipt.amount,
        at: receipt.at,
      })),
    );
  });
}
