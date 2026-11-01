import { SeasonFields } from '@Contexts/Listings/Domain/Listing/SeasonalPrices';
import { ListingReadModel } from '@Contexts/Listings/Application/ReadModel/ListingReadModel';

/** The listings as the read side shows them: what a screen needs, never an aggregate. */
export interface IListingQueries {
  /** The listing with this id, or null when none has it. Who may see it is the query's rule, not the port's. */
  findById(id: string): Promise<ListingReadModel | null>;
  /** The listings of one host, whatever their state, the most recently created first. */
  findByHost(hostId: string): Promise<ListingReadModel[]>;
  /** The seasons of the listing with this id, in date order: none when it has none, or when no listing has the id. */
  findSeasons(id: string): Promise<SeasonFields[]>;
}
