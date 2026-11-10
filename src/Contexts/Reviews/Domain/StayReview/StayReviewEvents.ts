import { DomainEvent } from '@Architecture/Domain';

/** A traveller reviewed a stay that took place. */
export class StayReviewedEvent extends DomainEvent<{ reviewId: string; bookingId: string; authorId: string }> {}

/** The host, or a manager of the listing's organisation, reviewed the guest of a stay that took place. */
export class GuestReviewedEvent extends DomainEvent<{ reviewId: string; bookingId: string; authorId: string }> {}

/** The host, or a manager of the listing's organisation, replied to the traveller's review of a stay: the one reply it will have. */
export class ReviewRepliedEvent extends DomainEvent<{ reviewId: string; bookingId: string; authorId: string }> {}
