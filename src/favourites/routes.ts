import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount } from '../accounts/routes';
import { answerErrors } from '../errors';
import { Favourites } from './favourites';

/** The favourites routes. Only a signed-in account has favourites, and each sees its own. */
export async function favouriteRoutes(
  app: FastifyInstance,
  { accounts, favourites }: { accounts: Accounts; favourites: Favourites },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);

  app.post<{ Params: { id: string } }>(
    '/listings/:id/favourite',
    { preValidation: signedIn },
    async (request, reply) => {
      await favourites.save(request.account!.id, request.params.id);
      return reply.code(200).send({ id: request.params.id });
    },
  );

  // Removing answers the same whether the listing was saved or not, so it can be repeated freely.
  app.post<{ Params: { id: string } }>(
    '/listings/:id/unfavourite',
    { preValidation: signedIn },
    async (request, reply) => {
      await favourites.remove(request.account!.id, request.params.id);
      return reply.code(200).send({ id: request.params.id });
    },
  );

  app.get('/favourites', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await favourites.mine(request.account!.id));
  });
}
