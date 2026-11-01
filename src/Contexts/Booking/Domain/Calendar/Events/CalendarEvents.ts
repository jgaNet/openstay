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

/** A booking took these nights of the listing: nobody else can book them, and its host cannot block them. */
export class NightsTakenEvent extends DomainEvent<{
  listingId: string;
  bookingId: string;
  nights: string[];
}> {}

/** The nights a request held are free again: its host declined it, or nobody decided it in time. */
export class NightsReleasedEvent extends DomainEvent<{
  listingId: string;
  bookingId: string;
  nights: string[];
}> {}
