import { AmenityName } from '@SharedKernel/Domain/Amenities';

import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';

/**
 * What a search narrows the published listings by. Each filter only removes listings: a highest nightly price
 * (`null` for none, in cents), the amenities a listing must have every one of, and whether it must allow pets.
 */
export interface ListingFilters {
  maxNightlyPrice: number | null;
  amenities: AmenityName[];
  petsAllowed: boolean;
}

/** The listings as read models, for the screens and for other contexts that ask. Never an aggregate. */
export interface IListingQueries {
  /** The listing with this id, in whatever state it is, or null when there is none. */
  findView(id: string): Promise<ListingView | null>;
  /** The host's listings in every state, the most recently created first. */
  findByHost(hostId: string): Promise<ListingView[]>;
  /**
   * The published listings of a city (whatever its case) that take that many guests and pass the filters, in the
   * stated order: the lowest nightly price first, then the listing first published, then by id. The same for everyone.
   * The filters remove listings and never reorder them.
   */
  findPublishedInCity(city: string, guests: number, filters: ListingFilters): Promise<ListingView[]>;
}
