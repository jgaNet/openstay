import { TravellerFavourite } from '@Contexts/Accounts/Application/ReadModel/TravellerExport';

/** A traveller's favourites, as Listings says them, answered by an adapter over Listings' read port (ADR 53). */
export interface ITravellerFavourites {
  favouritesOf(accountId: string): Promise<TravellerFavourite[]>;
}
