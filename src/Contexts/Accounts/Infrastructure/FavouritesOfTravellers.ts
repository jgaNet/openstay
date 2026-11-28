import { IFavouriteQueries } from '@Contexts/Listings/Domain/Favourites/Ports/IFavouriteQueries';
import { ExportedFavourite, ITravellerFavourites } from '@Contexts/Accounts/Application/Ports/ITravellerFavourites';

/** Answers which listings a traveller saved from Listings' read model. Accounts owns the question. */
export class FavouritesOfTravellers implements ITravellerFavourites {
  constructor(private readonly favourites: IFavouriteQueries) {}

  favouritesOf(travellerId: string): Promise<ExportedFavourite[]> {
    return this.favourites.findByTraveller(travellerId);
  }
}
