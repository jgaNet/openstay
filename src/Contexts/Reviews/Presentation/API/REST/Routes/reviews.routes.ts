import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyReviewsController } from '@Contexts/Reviews/Presentation/API/REST/Controllers/FastifyReviewsController';

/** The request body's shape only: whether a rating is in range or a comment long enough is the review's to refuse (API-BODY-SHAPE). */
export const ReviewBodySchema = {
  type: 'object',
  required: ['cleanliness', 'accuracy', 'communication', 'comment'],
  properties: {
    cleanliness: { type: 'integer' },
    accuracy: { type: 'integer' },
    communication: { type: 'integer' },
    comment: { type: 'string' },
  },
};

/** The reply's shape only: whether its text is 20 to 2,000 characters is the review's to refuse (API-BODY-SHAPE). */
export const ReplyBodySchema = {
  type: 'object',
  required: ['text'],
  properties: {
    text: { type: 'string' },
  },
};

export const GuestReviewBodySchema = {
  type: 'object',
  required: ['rating', 'comment'],
  properties: {
    rating: { type: 'integer' },
    comment: { type: 'string' },
    appreciation: { type: ['string', 'null'] },
  },
};

/** The report's shape only: whether its reason is 1 to 500 characters is the report's to refuse (API-BODY-SHAPE). */
export const ReportBodySchema = {
  type: 'object',
  required: ['reason'],
  properties: {
    reason: { type: 'string' },
  },
};

/** A host's rating: `overall` is `null` with no published review, and `count` is 0 then; the shape is all the transport checks. */
const HostRatingResSchema = {
  type: 'object',
  required: ['overall', 'count'],
  properties: {
    overall: { type: ['number', 'null'] },
    count: { type: 'integer' },
  },
} as const;

const RefusedSchema = {
  type: 'object',
  properties: { message: { type: 'string' } },
} as const;

/**
 * Mounted at the root, with the full paths: a traveller reviews a stay and the host reviews its guest; anyone reads a booking's
 * reviews and a listing's reviews; any signed-in account reads a traveller's guest reviews; anyone reads a host's rating (ADR 60, ADR 61).
 */
export const reviewRoutes = function (
  fastify: FastifyInstance,
  { reviewsModule }: { reviewsModule: Module },
  done: () => void,
) {
  const reviews = new FastifyReviewsController({ module: reviewsModule });

  fastify.post('/bookings/:id/review', { schema: { body: ReviewBodySchema } }, reviews.review.bind(reviews));
  fastify.post(
    '/bookings/:id/guest-review',
    { schema: { body: GuestReviewBodySchema } },
    reviews.guestReview.bind(reviews),
  );
  fastify.post('/reviews/:id/reply', { schema: { body: ReplyBodySchema } }, reviews.reply.bind(reviews));
  fastify.post('/reviews/:id/report', { schema: { body: ReportBodySchema } }, reviews.report.bind(reviews));
  fastify.get('/review-rules', {}, reviews.reviewRules.bind(reviews));
  fastify.get('/bookings/:id/reviews', {}, reviews.bookingReviews.bind(reviews));
  fastify.get('/listings/:id/reviews', {}, reviews.listingReviews.bind(reviews));
  fastify.get('/accounts/:id/guest-reviews', {}, reviews.guestReviewsOf.bind(reviews));
  fastify.get(
    '/hosts/:id/rating',
    { schema: { response: { 200: HostRatingResSchema, 404: RefusedSchema } } },
    reviews.hostRating.bind(reviews),
  );

  done();
};
