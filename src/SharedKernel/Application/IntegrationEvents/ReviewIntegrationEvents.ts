import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * A published review was reported by someone other than its author (feature 61). `reportId` is the id of the report, born in Reviews
 * when the review is reported and kept by every context that takes the report up (Moderation opens it on this id). `reviewId` is the
 * review reported, `reviewKind` says whether it is the traveller's review of the stay (`stay`) or the host's review of the guest
 * (`guest`), and `bookingId` is the stay both reviews are of. `authorId` is who wrote the review, `reporterId` the account that reported
 * it, `reason` what they said (1 to 500 characters) and `reportedAt` when, as an ISO 8601 instant.
 */
export interface ReviewReportedPayload {
  reportId: string;
  reviewId: string;
  reviewKind: 'stay' | 'guest';
  bookingId: string;
  authorId: string;
  reporterId: string;
  reason: string;
  reportedAt: string;
}

export class ReviewReportedIntegrationEvent extends IntegrationEvent<ReviewReportedPayload> {}
