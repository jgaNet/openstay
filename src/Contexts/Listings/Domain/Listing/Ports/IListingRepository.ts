import { IResult } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';

/** The listings as aggregates: loaded and saved whole. It answers two facts about the collection: the listings a host holds (ADR 52), those that propose a setting (ADR 124), and the one an upload link was opened for (ADR 129). */
export interface IListingRepository {
  findById(id: string): Promise<Listing | null>;
  /** Every listing the host holds, in the order they were made: what closing the host's account archives. */
  findByHost(hostId: string): Promise<Listing[]>;
  /** Every listing that proposes the words `key`, waiting for an administrator (ADR 124): what a decision on them settles. */
  findProposing(key: string): Promise<Listing[]>;
  /** The listing that opened the upload link `secret`, whether the link is still open or not (ADR 129); null if none ever did. */
  findByPhotoUploadLink(secret: string): Promise<Listing | null>;
  save(listing: Listing): Promise<IResult<undefined>>;
}
