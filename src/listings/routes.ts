import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { optionalAccount, requireAccount, requireRole } from '../accounts/routes';
import { answerErrors } from '../errors';
import { DescriptionInput, Listings } from './listings';
import { parseSearch, SearchQuery } from './search';

const descriptionSchema = {
  type: 'object',
  required: ['title', 'city', 'capacity', 'nightlyPrice', 'cleaningFee', 'cancellationPolicy'],
  properties: {
    title: { type: 'string' },
    city: { type: 'string' },
    capacity: { type: 'integer' },
    nightlyPrice: { type: 'integer' },
    cleaningFee: { type: 'integer' },
    cancellationPolicy: { type: 'string' },
  },
} as const;

/**
 * The listing routes. Authentication runs before the body is checked, so a request without a token
 * is answered `401` whatever its body; the rest of the refusals come from the listings themselves.
 */
export async function listingRoutes(
  app: FastifyInstance,
  { accounts, listings }: { accounts: Accounts; listings: Listings },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);
  const host = [requireAccount(accounts), requireRole('host')];

  app.post<{ Body: DescriptionInput }>(
    '/listings',
    { schema: { body: descriptionSchema }, preValidation: host },
    async (request, reply) => {
      const id = listings.create(request.account!.id, request.body);
      return reply.code(201).send({ id });
    },
  );

  // Anyone may search, signed in or not; a search that makes no sense is refused with a 400 by `parseSearch`.
  app.get<{ Querystring: SearchQuery }>('/listings', async (request, reply) => {
    return reply.code(200).send(listings.search(parseSearch(request.query)));
  });

  app.get('/listings/mine', { preValidation: host }, async (request, reply) => {
    return reply.code(200).send(listings.mine(request.account!.id));
  });

  app.get<{ Params: { id: string } }>(
    '/listings/:id',
    { preHandler: optionalAccount(accounts) },
    async (request, reply) => {
      return reply.code(200).send(listings.get(request.params.id, request.account?.id));
    },
  );

  app.put<{ Params: { id: string }; Body: DescriptionInput }>(
    '/listings/:id',
    { schema: { body: descriptionSchema }, preValidation: signedIn },
    async (request, reply) => {
      return reply.code(200).send(listings.update(request.params.id, request.account!.id, request.body));
    },
  );

  app.post<{ Params: { id: string } }>('/listings/:id/publish', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(listings.publish(request.params.id, request.account!.id));
  });

  app.post<{ Params: { id: string } }>('/listings/:id/suspend', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(listings.suspend(request.params.id, request.account!.id));
  });

  app.post<{ Params: { id: string } }>('/listings/:id/archive', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(listings.archive(request.params.id, request.account!.id));
  });
}
