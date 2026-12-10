import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { GetBookingReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetBookingReviews/GetBookingReviewsQueryHandler';
import { GetGuestReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetGuestReviews/GetGuestReviewsQueryHandler';
import { GetHostRatingQueryHandler } from '@Contexts/Reviews/Application/Queries/GetHostRating/GetHostRatingQueryHandler';
import { GetListingReviewsQueryHandler } from '@Contexts/Reviews/Application/Queries/GetListingReviews/GetListingReviewsQueryHandler';
import { ReplyToReviewCommandEvent } from '@Contexts/Reviews/Application/Commands/ReplyToReview/ReplyToReviewCommandEvent';
import { ReviewGuestCommandEvent } from '@Contexts/Reviews/Application/Commands/ReviewGuest/ReviewGuestCommandEvent';
import { ReviewStayCommandEvent } from '@Contexts/Reviews/Application/Commands/ReviewStay/ReviewStayCommandEvent';
import { ReportReviewCommandEvent } from '@Contexts/Reviews/Application/Commands/ReportReview/ReportReviewCommandEvent';
import { GetReviewRulesQueryHandler } from '@Contexts/Reviews/Application/Queries/GetReviewRules/GetReviewRulesQueryHandler';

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

  /** The host's review of the guest of the booking: a rating, a comment and an appreciation if they give one; accepted at once, its outcome followed by the operation. */
  async guestReview(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { rating: number; comment: string; appreciation?: string | null };
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      ReviewGuestCommandEvent.set({
        bookingId: req.params.id,
        rating: req.body.rating,
        comment: req.body.comment,
        appreciation: req.body.appreciation ?? null,
      }),
    );
  }

  /** The host's reply to a traveller's review: its text; accepted at once, its outcome followed by the operation. */
  async reply(req: FastifyRequest<{ Params: { id: string }; Body: { text: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(ReplyToReviewCommandEvent.set({ reviewId: req.params.id, text: req.body.text }));
  }

  /** A signed-in account's report of a published review: its reason; accepted at once, its outcome followed by the operation (ADR 63). */
  async report(req: FastifyRequest<{ Params: { id: string }; Body: { reason: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(ReportReviewCommandEvent.set({ reviewId: req.params.id, reason: req.body.reason }));
  }

  /** The published rules a comment and a host's reply are held to, for anyone (feature 61). */
  async reviewRules(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetReviewRulesQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) return reply.code(500).send({ message: result.error.message });
    return result.data;
  }

  /** The reviews of the booking, each one for anyone who reads the booking and may read it; a booking they do not read is a 404. */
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

  /** A host's rating over every listing they host, for anyone; an id no account has is a 404 (ADR 61). */
  async hostRating(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetHostRatingQueryHandler)
      .handle({ hostId: req.params.id }, req.executionContext);
    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return result.data;
  }

  /** The published guest reviews of a traveller, for any signed-in account; without a sign-in it is a 401. */
  async guestReviewsOf(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetGuestReviewsQueryHandler)
      .handle({ travellerId: req.params.id }, req.executionContext);
    if (result.isFailure()) return reply.code(400).send({ message: result.error.message });
    return result.data;
  }
}
