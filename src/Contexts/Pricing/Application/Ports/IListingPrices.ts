import { IResult } from '@Architecture/Domain';

import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';

/** The terms of the listings' prices: loaded by the listing they are the terms of, saved at the version they were read at. */
export interface IListingPrices {
  /** The terms of the listing, or null while nobody has priced it. */
  load(listingId: string): Promise<ListingPrices | null>;

  /** Stores the terms at version + 1, or fails with a ConcurrencyConflictException when they changed since they were read. */
  save(prices: ListingPrices): Promise<IResult<unknown>>;
}
