import { IResult } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';

/** The listings as aggregates: loaded and saved whole. It answers two facts about the collection: the listings a host holds (ADR 52), and those that propose a setting (ADR 124). */
export interface IListingRepository {
  findById(id: string): Promise<Listing | null>;
  /** Every listing the host holds, in the order they were made: what closing the host's account archives. */
  findByHost(hostId: string): Promise<Listing[]>;
  /** Every listing that proposes the words `key`, waiting for an administrator (ADR 124): what a decision on them settles. */
  findProposing(key: string): Promise<Listing[]>;
  save(listing: Listing): Promise<IResult<undefined>>;
}
