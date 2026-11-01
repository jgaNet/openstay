import { IResult } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';

export interface IListingRepository {
  /** The listing, or null when no listing has this id. */
  findById(id: string): Promise<Listing | null>;
  /** Stores version + 1; refuses a listing no longer at the stored version (ConcurrencyConflictException). */
  save(listing: Listing): Promise<IResult<void>>;
}
