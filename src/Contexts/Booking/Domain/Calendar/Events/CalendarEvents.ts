import { DomainEvent } from '@Architecture/Domain';

/** The host blocked these nights of the listing: nobody can book them. Only the nights it newly blocked. */
export class NightsBlockedEvent extends DomainEvent<{
  listingId: string;
  from: string;
  to: string;
  nights: string[];
}> {}

/** The host freed these blocked nights of the listing. Only the nights that were blocked. */
export class NightsUnblockedEvent extends DomainEvent<{
  listingId: string;
  from: string;
  to: string;
  nights: string[];
}> {}
