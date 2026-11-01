import { DomainEvent } from '@Architecture/Domain';

/** A host set the shortest and the longest stay of a listing, in nights. */
export class StayLimitsSetEvent extends DomainEvent<{
  listingId: string;
  hostId: string;
  minNights: number;
  maxNights: number;
}> {}
