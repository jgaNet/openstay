import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { GetBookingReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetBookingReviews/GetBookingReviewsQueryHandler';
import { GetListingReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetListingReviews/GetListingReviewsQueryHandler';
import { ReviewStayCommandEvent } from '@Contexts/Reviews/Application/Commands/ReviewStay/ReviewStayCommandEvent';

/** The reviews over HTTP: a review is accepted at once and its outcome followed by the operation; the reads answer now. */
export class FastifyReviewsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async review(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { cleanliness: number; accuracy: number; communication: number; comment: string };
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      ReviewStayCommandEvent.set({
        bookingId: req.params.id,
        cleanliness: req.body.cleanliness,
        accuracy: req.body.accuracy,
        communication: req.body.communication,
        comment: req.body.comment,
      }),
    );
  }

  /** The traveller's review of the booking, for anyone who reads the booking; a booking they do not read is a 404. */
  async bookingReviews(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetBookingReviewsQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return result.data;
  }

  /** The published reviews of the listing, the most recently written first. */
  async listingReviews(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetListingReviewsQueryHandler)
      .handle({ listingId: req.params.id }, req.executionContext);
    if (result.isFailure()) return reply.code(400).send({ message: result.error.message });
    return result.data;
  }
}
