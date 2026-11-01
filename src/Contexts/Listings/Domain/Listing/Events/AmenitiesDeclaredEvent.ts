import { DomainEvent } from '@Architecture/Domain';

/** A host declared the amenities of a listing: the whole set, in the order it was sent. */
export class AmenitiesDeclaredEvent extends DomainEvent<{ listingId: string; hostId: string; amenities: string[] }> {}
