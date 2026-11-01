import { DomainEvent } from '@Architecture/Domain';

/** A host blocked nights of a listing. Only the nights that were free until now are named: a block that changes nothing records nothing. */
export class NightsBlockedEvent extends DomainEvent<{ listingId: string; nights: string[] }> {}

/** A host freed nights of a listing. Only the nights that were blocked until now are named. */
export class NightsUnblockedEvent extends DomainEvent<{ listingId: string; nights: string[] }> {}

/** A booking took nights of a listing. Only the nights of the stay are named, all of them free until then. */
export class NightsTakenEvent extends DomainEvent<{ listingId: string; bookingId: string; nights: string[] }> {}

/** A booking's nights were released: declined, or expired. Only the nights that booking still held are named. */
export class NightsReleasedEvent extends DomainEvent<{ listingId: string; bookingId: string; nights: string[] }> {}
