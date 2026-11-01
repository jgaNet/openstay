import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { signedInAccount } from '../accounts/authentication';
import { Holds } from './holds';

export function registerHoldRoutes(server: FastifyInstance, accounts: Accounts, holds: Holds): void {
  server.post('/holds', async (request, reply) => {
    const actor = signedInAccount(accounts, request.headers.authorization, 'sign in to hold nights');
    const id = holds.create(actor, request.body);
    return reply.code(201).send({ id });
  });

  server.post('/holds/:id/release', async (request, reply) => {
    const { id } = request.params as { id: string };
    const actor = signedInAccount(accounts, request.headers.authorization, 'sign in to release a hold');
    holds.release(actor, id);
    return reply.code(200).send({ id });
  });

  server.get('/holds/mine', async (request, reply) => {
    const actor = signedInAccount(accounts, request.headers.authorization, 'sign in to see your holds');
    return reply.code(200).send(holds.listMine(actor));
  });
}
