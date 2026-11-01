/** A traveller's favourites as storage keeps them: the listings in the order they were saved, each with its moment. */
export interface FavouritesSnapshot {
  id: string;
  travellerId: string;
  version: number;
  saved: Array<{ listingId: string; savedAt: string }>;
}
