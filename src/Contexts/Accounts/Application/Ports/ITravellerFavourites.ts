import { TravellerFavourite } from '@Contexts/Accounts/Application/ReadModel/TravellerExport';

/** What the export reads of an account's favourites, asked of Listings through a port Accounts owns (docs/adr/0050-the-traveller-export.md). */
export interface ITravellerFavourites {
  /** The listings this account saved, as they are now. */
  listFor(accountId: string): Promise<TravellerFavourite[]>;
}
