import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount } from '../accounts/routes';
import { answerErrors } from '../errors';
import { HoldInput, Holds } from './holds';

const holdSchema = {
  type: 'object',
  required: ['listingId', 'checkIn', 'checkOut', 'guests'],
  properties: {
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'integer' },
  },
} as const;

/** The hold routes. Anyone signed in may hold a stay, and sees and releases only their own holds. */
export async function holdRoutes(app: FastifyInstance, { accounts, holds }: { accounts: Accounts; holds: Holds }) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);

  app.post<{ Body: HoldInput }>(
    '/holds',
    { schema: { body: holdSchema }, preValidation: signedIn },
    async (request, reply) => {
      const id = await holds.create(request.account!.id, request.body);
      return reply.code(201).send({ id });
    },
  );

  app.get('/holds/mine', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await holds.mine(request.account!.id));
  });

  app.post<{ Params: { id: string } }>('/holds/:id/release', { preValidation: signedIn }, async (request, reply) => {
    await holds.release(request.params.id, request.account!.id);
    return reply.code(200).send({ id: request.params.id });
  });
}
