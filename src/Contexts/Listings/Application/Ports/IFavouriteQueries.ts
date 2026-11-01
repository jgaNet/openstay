import { FavouriteReadModel } from '@Contexts/Listings/Application/ReadModel/FavouriteReadModel';

/** The favourites as a traveller's screen shows them: never an aggregate. */
export interface IFavouriteQueries {
  /** The listings a traveller saved, each as it is now, the most recently saved first. A listing that is no longer published stays, with its state. */
  findByTraveller(travellerId: string): Promise<FavouriteReadModel[]>;
}
