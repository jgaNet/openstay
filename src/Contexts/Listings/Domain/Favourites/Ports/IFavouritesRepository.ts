import { IResult } from '@Architecture/Domain';

import { Favourites } from '@Contexts/Listings/Domain/Favourites/Favourites';

/** Loads and saves a traveller's favourites: one aggregate per traveller. */
export interface IFavouritesRepository {
  /** The favourites of this traveller, or undefined when it has never saved a listing. */
  findByTraveller(travellerId: string): Promise<Favourites | undefined>;
  /**
   * Stores the favourites at their version + 1. A stale version is a ConcurrencyConflict: a failed result,
   * never thrown.
   */
  save(favourites: Favourites): Promise<IResult<unknown>>;
}
