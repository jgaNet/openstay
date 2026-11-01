import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/**
 * A saved listing as the favourites list shows it: what the listing says now, and its state now, so a listing
 * suspended or archived since it was saved still shows, with why it cannot be booked.
 */
export interface FavouriteView {
  id: string;
  title: string;
  city: string;
  nightlyPrice: number;
  status: ListingStatus;
}
