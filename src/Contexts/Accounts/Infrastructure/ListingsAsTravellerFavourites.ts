import { ITravellerFavourites } from '@Contexts/Accounts/Application/Ports/ITravellerFavourites';
import { IFavouriteRecords } from '@Contexts/Listings/Domain/Ports/IFavouriteRecords';

/** A traveller's favourites, answered by Listings' read port: Accounts keeps none of them (ADR 53). */
export class ListingsAsTravellerFavourites implements ITravellerFavourites {
  constructor(private records: IFavouriteRecords) {}

  favouritesOf(accountId: string) {
    return this.records.findByTraveller(accountId);
  }
}
