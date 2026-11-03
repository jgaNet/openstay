import { IResult } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';

/**
 * The listings as the write side needs them: whole aggregates, loaded at the version they were stored at. A
 * listing saved over a newer version is refused with a ConcurrencyConflict, and the handler re-reads (ADR 8).
 */
export interface IListings {
  load(id: string): Promise<Listing | null>;
  save(listing: Listing): Promise<IResult<unknown>>;
  /** The listings a host is the host of that are not archived, to be archived when the host closes the account (feature 50, ADR 54). */
  loadOfHost(hostId: string): Promise<Listing[]>;
}
