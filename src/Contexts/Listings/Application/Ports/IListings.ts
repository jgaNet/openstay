import { IResult } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';

/**
 * The listings as the write side needs them: whole aggregates, loaded at the version they were stored at. A
 * listing saved over a newer version is refused with a ConcurrencyConflict, and the handler re-reads (ADR 8).
 */
export interface IListings {
  load(id: string): Promise<Listing | null>;
  save(listing: Listing): Promise<IResult<unknown>>;
}
