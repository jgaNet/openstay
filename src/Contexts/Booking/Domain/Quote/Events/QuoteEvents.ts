import { DomainEvent } from '@Architecture/Domain';

/** A traveller was given a quote for a stay: what it cost, frozen as it was given. */
export interface StayQuotedPayload {
  quoteId: string;
  listingId: string;
  travellerId: string;
}

export class StayQuotedEvent extends DomainEvent<StayQuotedPayload> {}
