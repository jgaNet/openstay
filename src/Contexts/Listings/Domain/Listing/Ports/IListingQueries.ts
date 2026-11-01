import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';

/** The listings as read models, for the screens and for other contexts that ask. Never an aggregate. */
export interface IListingQueries {
  /** The listing with this id, in whatever state it is, or null when there is none. */
  findView(id: string): Promise<ListingView | null>;
  /** The host's listings in every state, the most recently created first. */
  findByHost(hostId: string): Promise<ListingView[]>;
  /**
   * The published listings of a city (whatever its case) that take that many guests, in the stated order:
   * the lowest nightly price first, then the listing first published, then by id. The same for everyone.
   */
  findPublishedInCity(city: string, guests: number): Promise<ListingView[]>;
}
