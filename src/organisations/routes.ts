import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount, requireRole } from '../accounts/routes';
import { answerErrors } from '../errors';
import { Organisations } from './organisations';

const createSchema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string' } },
} as const;

const moveSchema = {
  type: 'object',
  required: ['organisationId'],
  properties: { organisationId: { type: 'string' } },
} as const;

/**
 * The organisation routes. Only a signed-in host creates an organisation, and its owner alone reads it; a listing moves
 * into one only at the hand of its host, who is also its owner.
 */
export async function organisationRoutes(
  app: FastifyInstance,
  { accounts, organisations }: { accounts: Accounts; organisations: Organisations },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);
  const host = [requireAccount(accounts), requireRole('host')];

  app.post<{ Body: { name: string } }>(
    '/organisations',
    { schema: { body: createSchema }, preValidation: host },
    async (request, reply) => {
      const id = organisations.create(request.account!.id, request.body.name);
      return reply.code(201).send({ id });
    },
  );

  // Registered before `/organisations/:id`, so `mine` is never read as an identifier.
  app.get('/organisations/mine', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(organisations.mine(request.account!.id));
  });

  app.get<{ Params: { id: string } }>('/organisations/:id', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(organisations.get(request.params.id, request.account!.id));
  });

  app.post<{ Params: { id: string }; Body: { organisationId: string } }>(
    '/listings/:id/move-to-organisation',
    { schema: { body: moveSchema }, preValidation: host },
    async (request, reply) => {
      return reply
        .code(200)
        .send(organisations.moveListing(request.params.id, request.account!.id, request.body.organisationId));
    },
  );
}
