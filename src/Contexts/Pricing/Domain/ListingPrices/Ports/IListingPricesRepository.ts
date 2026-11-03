import { IResult } from '@Architecture/Domain';

import { ListingPrices } from '@Contexts/Pricing/Domain/ListingPrices/ListingPrices';

/**
 * The prices of the listings, as aggregates: read when a command runs and saved with the version it was read at (ADR 8).
 * A listing whose prices were never set has none here, and the command starts them from `ListingPrices.create`.
 */
export interface IListingPricesRepository {
  /** The prices of the listing, or `null` while none have been set. */
  findByListing(listingId: string): Promise<ListingPrices | null>;
  /** Stores the prices at the version they were read at plus one; a save the version refuses is a conflict. */
  save(prices: ListingPrices): Promise<IResult<undefined>>;
}
