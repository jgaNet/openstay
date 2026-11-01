import { FavouriteView } from '@Contexts/Listings/Application/ReadModel/FavouriteView';

/** What the favourites screen reads. Read models only: never an aggregate. */
export interface IFavouriteQueries {
  /** The listings a traveller saved, the most recently saved first, each as the listing is now. */
  listFor(travellerId: string): Promise<FavouriteView[]>;
}
