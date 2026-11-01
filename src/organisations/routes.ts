import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { signedInAccount } from '../accounts/authentication';
import { Organisations } from './organisations';

export function registerOrganisationRoutes(
  server: FastifyInstance,
  accounts: Accounts,
  organisations: Organisations,
): void {
  const signIn = (authorization: string | undefined) =>
    signedInAccount(accounts, authorization, 'sign in to manage organisations');

  server.post('/organisations', async (request, reply) => {
    const id = organisations.create(signIn(request.headers.authorization), request.body);
    return reply.code(201).send({ id });
  });

  // Registered before `/organisations/:id`, so `mine` is never taken for an id.
  server.get('/organisations/mine', async (request, reply) => {
    return reply.code(200).send(organisations.listMine(signIn(request.headers.authorization)));
  });

  server.get('/organisations/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.code(200).send(organisations.read(signIn(request.headers.authorization), id));
  });

  // Adding an account as a member answers 201 when it is newly a member, and 200 when its role was changed.
  server.post('/organisations/:id/members', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { member, added } = organisations.addMember(signIn(request.headers.authorization), id, request.body);
    return reply.code(added ? 201 : 200).send(member);
  });

  server.post('/organisations/:id/members/:accountId/remove', async (request, reply) => {
    const { id, accountId } = request.params as { id: string; accountId: string };
    return reply.code(200).send(organisations.removeMember(signIn(request.headers.authorization), id, accountId));
  });

  server.post('/listings/:id/move-to-organisation', async (request, reply) => {
    const { id } = request.params as { id: string };
    const listing = organisations.moveListing(signIn(request.headers.authorization), id, request.body);
    return reply.code(200).send(listing);
  });
}
