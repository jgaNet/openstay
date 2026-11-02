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

const memberSchema = {
  type: 'object',
  required: ['email', 'role'],
  properties: { email: { type: 'string' }, role: { type: 'string' } },
} as const;

/**
 * The organisation routes. Only a signed-in host creates an organisation; its owner and its members read it, and only
 * its owner brings members in and takes them out. A listing moves into one only at the hand of its host, who is also its
 * owner.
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
      const id = await organisations.create(request.account!.id, request.body.name);
      return reply.code(201).send({ id });
    },
  );

  // Registered before `/organisations/:id`, so `mine` is never read as an identifier.
  app.get('/organisations/mine', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await organisations.mine(request.account!.id));
  });

  app.get<{ Params: { id: string } }>('/organisations/:id', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await organisations.get(request.params.id, request.account!.id));
  });

  // The owner brings an account in as a manager or a viewer, or changes the role of a member by adding it again. A new
  // member answers 201, a member whose role changed answers 200; each answers the member as it now stands.
  app.post<{ Params: { id: string }; Body: { email: string; role: string } }>(
    '/organisations/:id/members',
    { schema: { body: memberSchema }, preValidation: signedIn },
    async (request, reply) => {
      const { member, added } = await organisations.addMember(
        request.params.id,
        request.account!.id,
        request.body.email,
        request.body.role,
      );
      return reply.code(added ? 201 : 200).send(member);
    },
  );

  // The owner takes a member out: it loses what its role gave it at once. Answers the account removed.
  app.post<{ Params: { id: string; accountId: string } }>(
    '/organisations/:id/members/:accountId/remove',
    { preValidation: signedIn },
    async (request, reply) => {
      return reply.code(200).send({
        accountId: await organisations.removeMember(request.params.id, request.account!.id, request.params.accountId),
      });
    },
  );

  app.post<{ Params: { id: string }; Body: { organisationId: string } }>(
    '/listings/:id/move-to-organisation',
    { schema: { body: moveSchema }, preValidation: host },
    async (request, reply) => {
      return reply
        .code(200)
        .send(await organisations.moveListing(request.params.id, request.account!.id, request.body.organisationId));
    },
  );
}
