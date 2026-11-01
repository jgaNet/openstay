import { ListingView } from '@Contexts/Listings/Application/ReadModel/ListingView';
import { NightlyPriceView } from '@Contexts/Listings/Application/ReadModel/NightlyPriceView';
import { NightSpanFields } from '@Contexts/Listings/Domain/Listing/NightSpan';

/** What screens read of listings. Read models only: never an aggregate. */
export interface IListingQueries {
  /** The listing with this id, or undefined when there is none. */
  findView(id: string): Promise<ListingView | undefined>;
  /** Every listing of this host, whatever its state, the most recently created first. */
  listByHost(hostId: string): Promise<ListingView[]>;
  /**
   * The nightly price of each night of a range, in date order, for a caller who sees the listing (a published one
   * anyone sees, another state only its host). Undefined for anyone else, as for an id never used.
   */
  nightlyPrices(
    id: string,
    callerId: string | undefined,
    span: NightSpanFields,
  ): Promise<NightlyPriceView[] | undefined>;
}
