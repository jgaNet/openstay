import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { signedInAccount } from '../accounts/authentication';
import { Quotes } from './quotes';

export function registerQuoteRoutes(server: FastifyInstance, accounts: Accounts, quotes: Quotes): void {
  server.post('/quotes', async (request, reply) => {
    const actor = await signedInAccount(accounts, request.headers.authorization, 'sign in to ask for a quote');
    const id = await quotes.create(actor, request.body);
    return reply.code(201).send({ id });
  });

  // Registered before `/quotes/:id`, so `mine` is never taken for an id.
  server.get('/quotes/mine', async (request, reply) => {
    const actor = await signedInAccount(accounts, request.headers.authorization, 'sign in to see your quotes');
    return reply.code(200).send(await quotes.listMine(actor));
  });

  server.get('/quotes/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const actor = await signedInAccount(accounts, request.headers.authorization, 'sign in to read a quote');
    return reply.code(200).send(await quotes.read(actor, id));
  });
}
