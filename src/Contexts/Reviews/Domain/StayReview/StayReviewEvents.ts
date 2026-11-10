import { DomainEvent } from '@Architecture/Domain';

/** A traveller reviewed a stay that took place. */
export class StayReviewedEvent extends DomainEvent<{ reviewId: string; bookingId: string; authorId: string }> {}
