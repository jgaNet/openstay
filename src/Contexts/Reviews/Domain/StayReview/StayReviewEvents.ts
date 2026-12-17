import { DomainEvent } from '@Architecture/Domain';

/** A traveller reviewed a stay that took place. */
export class StayReviewedEvent extends DomainEvent<{ reviewId: string; bookingId: string; authorId: string }> {}

/** The host, or a manager of the listing's organisation, reviewed the guest of a stay that took place. */
export class GuestReviewedEvent extends DomainEvent<{ reviewId: string; bookingId: string; authorId: string }> {}

/** The host, or a manager of the listing's organisation, replied to the traveller's review of a stay: the one reply it will have. */
export class ReviewRepliedEvent extends DomainEvent<{ reviewId: string; bookingId: string; authorId: string }> {}

/**
 * A review of a stay was removed because an administrator upheld a report of it (feature 65). The reply goes with it; the ratings of its
 * listing and its host are those of the reviews that remain.
 */
export class ReviewRemovedEvent extends DomainEvent<{ reviewId: string; bookingId: string; authorId: string }> {}

/**
 * A review removed by an upheld report is shown again, with its reply, because the decision was reversed on appeal (ADR 154): the ratings
 * of its listing and its host count it again.
 */
export class ReviewRestoredEvent extends DomainEvent<{ reviewId: string; bookingId: string; authorId: string }> {}

/**
 * An account other than its author reported a published review of a stay. The report has its own id, born here, and is the one the
 * integration event carries to Moderation (ADR 63): `reviewKind` is `stay` for the traveller's review and `guest` for the host's.
 */
export class ReviewReportedEvent extends DomainEvent<{
  reportId: string;
  reviewId: string;
  reviewKind: 'stay' | 'guest';
  bookingId: string;
  authorId: string;
  reporterId: string;
  reason: string;
  reportedAt: string;
}> {}
