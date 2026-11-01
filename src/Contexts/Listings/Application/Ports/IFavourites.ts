import { IResult } from '@Architecture/Domain';

import { Favourites } from '@Contexts/Listings/Domain/Favourites/Favourites';

/**
 * A traveller's favourites as the write side needs them: the whole list, loaded at the version it was stored at. A list
 * saved over a newer version is refused with a ConcurrencyConflict, and the handler re-reads (ADR 8).
 */
export interface IFavourites {
  load(travellerId: string): Promise<Favourites | null>;
  save(favourites: Favourites): Promise<IResult<unknown>>;
}
