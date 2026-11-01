import { DomainEvent } from '@Architecture/Domain';

/** A host blocked nights of a listing. Only the nights that were free until now are named: a block that changes nothing records nothing. */
export class NightsBlockedEvent extends DomainEvent<{ listingId: string; nights: string[] }> {}

/** A host freed nights of a listing. Only the nights that were blocked until now are named. */
export class NightsUnblockedEvent extends DomainEvent<{ listingId: string; nights: string[] }> {}
