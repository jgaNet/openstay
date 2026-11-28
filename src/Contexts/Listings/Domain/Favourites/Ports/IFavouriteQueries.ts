import { FavouriteView } from '@Contexts/Listings/Domain/Favourites/FavouriteReadModels';

/** The favourites as read models, for the screens. Never an aggregate. */
export interface IFavouriteQueries {
  /** The listings a traveller saved, the most recently saved first, each as its listing is now. Nobody else's are read. */
  findByTraveller(travellerId: string): Promise<FavouriteView[]>;
}
