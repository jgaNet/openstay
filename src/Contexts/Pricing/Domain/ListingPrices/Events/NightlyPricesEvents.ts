import { DomainEvent } from '@Architecture/Domain';

/** A host, or a manager of the listing's organisation, set the price of many nights of a listing: the fact, night by night. */
export class NightlyPricesSetEvent extends DomainEvent<{
  listingId: string;
  prices: { date: string; nightlyPrice: number }[];
}> {}
