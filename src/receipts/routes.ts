import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount } from '../accounts/routes';
import { answerErrors } from '../errors';
import type { Database } from '../database';
import { receiptsOf } from './receipts';

/** The receipt routes. A signed-in account lists the receipts of its own bookings, the most recent first. */
export async function receiptRoutes(
  app: FastifyInstance,
  { accounts, database }: { accounts: Accounts; database: Database },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);

  app.get('/receipts/mine', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await receiptsOf(database, request.account!.id));
  });
}
