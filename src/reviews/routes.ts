import type { FastifyInstance } from 'fastify';
import { Accounts } from '../accounts/accounts';
import { optionalAccount, requireAccount } from '../accounts/routes';
import { answerErrors } from '../errors';
import { GuestReviewInput, GuestReviews } from './guest-reviews';
import { Ratings } from './ratings';
import { ReplyInput, ReviewReplies } from './replies';
import { Reviews, ReviewInput } from './reviews';
import { REVIEW_RULES } from './rules';
import { ReviewReports } from './reports';

/** A rating: a whole number from 1 to 5. */
const rating = { type: 'integer', minimum: 1, maximum: 5 } as const;

// A comment or a reply is a string here; its length and its content are checked by the review rules (see `checkText`), which
// refuse one that breaks them at once, naming the rule, so a text is never refused by the schema for its length.
const reviewSchema = {
  type: 'object',
  required: ['cleanliness', 'accuracy', 'communication', 'comment'],
  properties: {
    cleanliness: rating,
    accuracy: rating,
    communication: rating,
    comment: { type: 'string' },
  },
} as const;

const guestReviewSchema = {
  type: 'object',
  required: ['rating', 'comment'],
  properties: {
    rating,
    comment: { type: 'string' },
  },
} as const;

const replySchema = {
  type: 'object',
  required: ['text'],
  properties: {
    text: { type: 'string' },
  },
} as const;

/** A report's reason: 1 to 500 characters. */
const reportSchema = {
  type: 'object',
  required: ['reason'],
  properties: {
    reason: { type: 'string', minLength: 1, maxLength: 500 },
  },
} as const;

/**
 * The review routes. The traveller of a stay writes its review once, from the day after check-out up to 14 days after it, and the
 * host of its listing (or a manager of its organisation) writes the review of the guest in the same window. The host or a manager
 * replies once to the traveller's review, once it is published. Anyone who may see a booking reads its two reviews: each one its
 * author always, anyone else once both are written or its window has closed. Any signed-in account reads the published reviews of a
 * traveller, written by its hosts. Anyone who may see a listing reads its published reviews, the most recently written first, each
 * with its reply. Anyone reads the rating of a host, from the published reviews of its listings. Anyone reads the review rules, and a
 * signed-in account other than the author of a published review reports it, once.
 */
export async function reviewRoutes(
  app: FastifyInstance,
  {
    accounts,
    reviews,
    guestReviews,
    ratings,
    replies,
    reports,
  }: {
    accounts: Accounts;
    reviews: Reviews;
    guestReviews: GuestReviews;
    ratings: Ratings;
    replies: ReviewReplies;
    reports: ReviewReports;
  },
) {
  app.setErrorHandler(answerErrors);

  const signedIn = requireAccount(accounts);

  // The review rules, published: anyone reads them, signed in or not.
  app.get('/review-rules', async (_request, reply) => {
    return reply.code(200).send(REVIEW_RULES);
  });

  app.post<{ Params: { id: string }; Body: { reason: string } }>(
    '/reviews/:id/report',
    { schema: { body: reportSchema }, preValidation: signedIn },
    async (request, reply) => {
      const id = await reports.report(request.params.id, request.account!.id, request.body.reason);
      return reply.code(201).send({ id });
    },
  );

  app.post<{ Params: { id: string }; Body: ReviewInput }>(
    '/bookings/:id/review',
    { schema: { body: reviewSchema }, preValidation: signedIn },
    async (request, reply) => {
      const id = await reviews.write(request.params.id, request.account!.id, request.body);
      return reply.code(201).send({ id });
    },
  );

  app.post<{ Params: { id: string }; Body: ReplyInput }>(
    '/reviews/:id/reply',
    { schema: { body: replySchema }, preValidation: signedIn },
    async (request, reply) => {
      const id = await replies.write(request.params.id, request.account!.id, request.body);
      return reply.code(201).send({ id });
    },
  );

  app.post<{ Params: { id: string }; Body: GuestReviewInput }>(
    '/bookings/:id/guest-review',
    { schema: { body: guestReviewSchema }, preValidation: signedIn },
    async (request, reply) => {
      const id = await guestReviews.write(request.params.id, request.account!.id, request.body);
      return reply.code(201).send({ id });
    },
  );

  app.get<{ Params: { id: string } }>('/bookings/:id/reviews', { preValidation: signedIn }, async (request, reply) => {
    const viewerId = request.account!.id;
    return reply.code(200).send({
      traveller: await reviews.ofBooking(request.params.id, viewerId),
      host: await guestReviews.ofBooking(request.params.id, viewerId),
    });
  });

  app.get<{ Params: { id: string } }>(
    '/accounts/:id/guest-reviews',
    { preValidation: signedIn },
    async (request, reply) => {
      return reply.code(200).send(await guestReviews.ofAccount(request.params.id));
    },
  );

  app.get<{ Params: { id: string } }>(
    '/listings/:id/reviews',
    { preHandler: optionalAccount(accounts) },
    async (request, reply) => {
      return reply.code(200).send(await reviews.ofListing(request.params.id, request.account?.id));
    },
  );

  // Anyone reads the rating of a host, signed in or not: its published reviews across all its listings.
  app.get<{ Params: { id: string } }>('/hosts/:id/rating', async (request, reply) => {
    return reply.code(200).send(await ratings.ofHost(request.params.id));
  });
}
