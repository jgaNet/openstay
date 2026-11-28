import { IResult } from '@Architecture/Domain';

import { Favourites } from '@Contexts/Listings/Domain/Favourites/Favourites';

/** The favourites lists as aggregates: one per traveller, loaded and saved whole. It answers no fact about the collection. */
export interface IFavouritesRepository {
  /** The traveller's list, or null when nothing has ever been saved to it. */
  findByTraveller(travellerId: string): Promise<Favourites | null>;
  save(favourites: Favourites): Promise<IResult<undefined>>;
}
