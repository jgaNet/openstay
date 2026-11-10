import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyReviewsController } from '@Contexts/Reviews/Presentation/API/REST/Controllers/FastifyReviewsController';

/** The request body's shape only: whether a rating is in range or a comment long enough is the review's to refuse (API-BODY-SHAPE). */
const ReviewBodySchema = {
  type: 'object',
  required: ['cleanliness', 'accuracy', 'communication', 'comment'],
  properties: {
    cleanliness: { type: 'integer' },
    accuracy: { type: 'integer' },
    communication: { type: 'integer' },
    comment: { type: 'string' },
  },
};

const GuestReviewBodySchema = {
  type: 'object',
  required: ['rating', 'comment'],
  properties: {
    rating: { type: 'integer' },
    comment: { type: 'string' },
  },
};

/**
 * Mounted at the root, with the full paths: a traveller reviews a stay and the host reviews its guest; anyone reads a booking's
 * reviews and a listing's reviews; any signed-in account reads a traveller's guest reviews (ADR 60).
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
  fastify.get('/bookings/:id/reviews', {}, reviews.bookingReviews.bind(reviews));
  fastify.get('/listings/:id/reviews', {}, reviews.listingReviews.bind(reviews));
  fastify.get('/accounts/:id/guest-reviews', {}, reviews.guestReviewsOf.bind(reviews));

  done();
};
