/** A listing the traveller saved, as it is now. */
export interface ExportedFavourite {
  id: string;
  title: string;
  city: string;
  nightlyPrice: number;
  status: string;
}

/**
 * The listings a traveller saved, the most recently saved first: a fact of Listings, asked by Accounts through a port
 * Accounts owns, and answered by an adapter over Listings' read model.
 */
export interface ITravellerFavourites {
  favouritesOf(travellerId: string): Promise<ExportedFavourite[]>;
}
