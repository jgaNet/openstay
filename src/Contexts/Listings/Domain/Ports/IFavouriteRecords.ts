import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/** A saved listing as a traveller's own export reads it (ADR 53): what it says now, its state included. */
export interface FavouriteRecord {
  id: string;
  title: string;
  city: string;
  nightlyPrice: number;
  status: ListingStatus;
}

/**
 * Listings' answer to the other contexts about a traveller's favourites (ADR 53): Accounts asks it, through a port of its own, to build
 * a traveller's export. The favourites of one traveller only, the most recently saved first.
 */
export interface IFavouriteRecords {
  findByTraveller(travellerId: string): Promise<FavouriteRecord[]>;
}
