import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount } from '../accounts/routes';
import { answerErrors } from '../errors';
import { TravellerExport } from './traveller-export';

/** The export routes. A signed-in account exports its own data, and only its own. */
export async function exportRoutes(
  app: FastifyInstance,
  { accounts, travellerExport }: { accounts: Accounts; travellerExport: TravellerExport },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);

  app.get('/accounts/me/export', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await travellerExport.of(request.account!));
  });
}
