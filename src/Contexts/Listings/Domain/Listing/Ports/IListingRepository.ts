import { Id, IResult } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';

/** Loads and saves listings. */
export interface IListingRepository {
  findById(id: Id): Promise<Listing | undefined>;
  /**
   * Stores the listing at its version + 1. A stale version is a ConcurrencyConflict: a failed result,
   * never thrown.
   */
  save(listing: Listing): Promise<IResult<unknown>>;
}
