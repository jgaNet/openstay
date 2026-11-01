import { ListingView } from '@Contexts/Listings/Application/ReadModel/ListingView';

/** What screens read of listings. Read models only: never an aggregate. */
export interface IListingQueries {
  /** The listing with this id, or undefined when there is none. */
  findView(id: string): Promise<ListingView | undefined>;
  /** Every listing of this host, whatever its state, the most recently created first. */
  listByHost(hostId: string): Promise<ListingView[]>;
}
