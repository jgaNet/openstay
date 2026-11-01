import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/** A saved listing as the favourites list shows it: what it says now, its state included, so a traveller sees why it cannot be booked. */
export interface FavouriteReadModel {
  id: string;
  title: string;
  city: string;
  nightlyPrice: number;
  status: ListingStatus;
}
