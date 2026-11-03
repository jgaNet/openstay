import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { signedInAccount } from '../accounts/authentication';
import { Favourites } from './favourites';

export function registerFavouriteRoutes(server: FastifyInstance, accounts: Accounts, favourites: Favourites): void {
  server.post('/listings/:id/favourite', async (request, reply) => {
    const { id } = request.params as { id: string };
    const account = await signedInAccount(accounts, request.headers.authorization, 'sign in to save favourites');
    await favourites.save(account, id);
    return reply.code(200).send({ id });
  });

  server.post('/listings/:id/unfavourite', async (request, reply) => {
    const { id } = request.params as { id: string };
    const account = await signedInAccount(accounts, request.headers.authorization, 'sign in to remove favourites');
    await favourites.remove(account, id);
    return reply.code(200).send({ id });
  });

  server.get('/favourites', async (request, reply) => {
    const account = await signedInAccount(accounts, request.headers.authorization, 'sign in to read your favourites');
    return reply.code(200).send(await favourites.listFor(account));
  });
}
