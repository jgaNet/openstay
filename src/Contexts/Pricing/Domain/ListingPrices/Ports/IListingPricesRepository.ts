import { IResult } from '@Architecture/Domain';

import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';

/** Loads and saves a listing's prices: one aggregate per listing. */
export interface IListingPricesRepository {
  /** The prices of this listing, or undefined when none were ever set. */
  findByListing(listingId: string): Promise<ListingPrices | undefined>;
  /**
   * Stores the prices at their version + 1. A stale version is a ConcurrencyConflict: a failed result, never thrown.
   */
  save(prices: ListingPrices): Promise<IResult<unknown>>;
}
