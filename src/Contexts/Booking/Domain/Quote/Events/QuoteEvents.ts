import { DomainEvent } from '@Architecture/Domain';

/** A traveller asked for a quote of a stay: the fact, with the minimum a subscriber needs to know whom it concerns. */
export class StayQuotedEvent extends DomainEvent<{ quoteId: string; listingId: string; travellerId: string }> {}
