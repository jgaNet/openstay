import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { optionalAccount, requireAccount } from '../accounts/routes';
import { answerErrors } from '../errors';
import { Reviews, ReviewInput } from './reviews';

/** A rating: a whole number from 1 to 5. */
const rating = { type: 'integer', minimum: 1, maximum: 5 } as const;

const reviewSchema = {
  type: 'object',
  required: ['cleanliness', 'accuracy', 'communication', 'comment'],
  properties: {
    cleanliness: rating,
    accuracy: rating,
    communication: rating,
    comment: { type: 'string', minLength: 20, maxLength: 2000 },
  },
} as const;

/**
 * The review routes. The traveller of a stay writes its review once, from the day after check-out up to 14 days after it. Anyone
 * who may see a booking reads its traveller's review: its author always, anyone else once it is published. Anyone who may see a
 * listing reads its published reviews, the most recently written first.
 */
export async function reviewRoutes(
  app: FastifyInstance,
  { accounts, reviews }: { accounts: Accounts; reviews: Reviews },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);

  app.post<{ Params: { id: string }; Body: ReviewInput }>(
    '/bookings/:id/review',
    { schema: { body: reviewSchema }, preValidation: signedIn },
    async (request, reply) => {
      const id = await reviews.write(request.params.id, request.account!.id, request.body);
      return reply.code(201).send({ id });
    },
  );

  app.get<{ Params: { id: string } }>('/bookings/:id/reviews', { preValidation: signedIn }, async (request, reply) => {
    return reply.code(200).send({ traveller: await reviews.ofBooking(request.params.id, request.account!.id) });
  });

  app.get<{ Params: { id: string } }>(
    '/listings/:id/reviews',
    { preHandler: optionalAccount(accounts) },
    async (request, reply) => {
      return reply.code(200).send(await reviews.ofListing(request.params.id, request.account?.id));
    },
  );
}
