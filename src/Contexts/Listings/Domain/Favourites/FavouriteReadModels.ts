import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/**
 * A saved listing as the favourites screen reads it: what the listing says now, in whatever state it is, so that a
 * listing suspended or archived since it was saved shows that state and stays in the list.
 */
export interface FavouriteView {
  id: string;
  title: string;
  city: string;
  nightlyPrice: number;
  /** The currency of the nightly price, ISO 4217 (ADR 86). */
  currency: string;
  status: ListingStatus;
}
