import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/** A listing a traveller saved, as it is now: what it says, and its state, so a listing since suspended or archived still shows. */
export interface FavouriteRecord {
  id: string;
  title: string;
  city: string;
  nightlyPrice: number;
  status: ListingStatus;
}

/**
 * What Listings tells of one traveller's favourites, for that traveller's export (docs/adr/0050-the-traveller-export.md). It
 * lives in Listings' Domain so that Accounts, which assembles the export, can import it; the adapter over the favourites'
 * read model sits in Accounts' Infrastructure. Read models only.
 */
export interface ITravellerFavouriteQueries {
  /** The listings a traveller saved, the most recently saved first. */
  listFor(travellerId: string): Promise<FavouriteRecord[]>;
}
