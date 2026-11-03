import { Id, IResult } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';

/** Loads and saves listings. */
export interface IListingRepository {
  findById(id: Id): Promise<Listing | undefined>;
  /** The listings this host holds that are not archived yet: what closing the host's account archives (docs/adr/0051). */
  findByHost(hostId: string): Promise<Listing[]>;
  /**
   * Stores the listing at its version + 1. A stale version is a ConcurrencyConflict: a failed result,
   * never thrown.
   */
  save(listing: Listing): Promise<IResult<unknown>>;
}
