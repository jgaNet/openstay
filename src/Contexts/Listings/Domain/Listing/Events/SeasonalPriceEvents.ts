import { DomainEvent } from '@Architecture/Domain';

/** A host set a nightly price for a range of nights of a listing: a later season replaces an earlier one on the nights they share. */
export class SeasonalPriceSetEvent extends DomainEvent<{
  listingId: string;
  hostId: string;
  from: string;
  to: string;
  nightlyPrice: number;
}> {}

/** A host cleared a range of nights of a listing: those nights go back to the listing's nightly price. */
export class SeasonalPricesClearedEvent extends DomainEvent<{
  listingId: string;
  hostId: string;
  from: string;
  to: string;
}> {}
