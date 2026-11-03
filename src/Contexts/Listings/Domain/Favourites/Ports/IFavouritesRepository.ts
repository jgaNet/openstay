import { IResult } from '@Architecture/Domain';

import { Favourites } from '@Contexts/Listings/Domain/Favourites/Favourites';

/** Loads and saves a traveller's favourites: one aggregate per traveller. */
export interface IFavouritesRepository {
  /** The favourites of this traveller, or undefined when it has never saved a listing. */
  findByTraveller(travellerId: string): Promise<Favourites | undefined>;
  /**
   * Forgets the traveller's list altogether, with its entries: what closing the account does to it. Nothing is recorded, since
   * a list that is forgotten is no business fact (docs/adr/0051).
   */
  forget(travellerId: string): Promise<IResult<unknown>>;
  /**
   * Stores the favourites at their version + 1. A stale version is a ConcurrencyConflict: a failed result,
   * never thrown.
   */
  save(favourites: Favourites): Promise<IResult<unknown>>;
}
