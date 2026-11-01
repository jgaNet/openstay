import { IResult } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';

/** The listings as aggregates: loaded and saved whole. It answers no fact about the collection. */
export interface IListingRepository {
  findById(id: string): Promise<Listing | null>;
  save(listing: Listing): Promise<IResult<undefined>>;
}
