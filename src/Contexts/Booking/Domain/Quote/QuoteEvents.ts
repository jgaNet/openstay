import { DomainEvent } from '@Architecture/Domain';

/** A traveller was given a quote for a stay: the fact the Quote aggregate records when it is created. */
export class StayQuotedEvent extends DomainEvent<{ quoteId: string; listingId: string; travellerId: string }> {}
