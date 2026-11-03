import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { requireAccount } from '../accounts/routes';
import { answerErrors } from '../errors';
import { QuoteInput, Quotes } from './quotes';

const quoteSchema = {
  type: 'object',
  required: ['listingId', 'checkIn', 'checkOut', 'guests'],
  properties: {
    listingId: { type: 'string' },
    checkIn: { type: 'string' },
    checkOut: { type: 'string' },
    guests: { type: 'integer' },
    code: { type: 'string' },
  },
} as const;

/** The quote routes. Anyone signed in may ask for a quote; only the one who asked may read it. */
export async function quoteRoutes(app: FastifyInstance, { accounts, quotes }: { accounts: Accounts; quotes: Quotes }) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);

  app.post<{ Body: QuoteInput }>(
    '/quotes',
    { schema: { body: quoteSchema }, preValidation: signedIn },
    async (request, reply) => {
      const id = await quotes.create(request.account!.id, request.body);
      return reply.code(201).send({ id });
    },
  );

  // The quotes the signed-in traveller asked for, the most recent first, each with whether it is still valid.
  app.get('/quotes/mine', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await quotes.mine(request.account!.id));
  });

  app.get<{ Params: { id: string } }>('/quotes/:id', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send(await quotes.get(request.params.id, request.account!.id));
  });
}
