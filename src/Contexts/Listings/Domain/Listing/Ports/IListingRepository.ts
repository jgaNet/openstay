import { IResult } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';

/** The listings as aggregates: loaded and saved whole. It answers one fact about the collection: the listings a host holds (ADR 52). */
export interface IListingRepository {
  findById(id: string): Promise<Listing | null>;
  /** Every listing the host holds, in the order they were made: what closing the host's account archives. */
  findByHost(hostId: string): Promise<Listing[]>;
  save(listing: Listing): Promise<IResult<undefined>>;
}
