import { ListingView } from '@Contexts/Listings/Application/ReadModel/ListingView';
import { NightlyPriceView } from '@Contexts/Listings/Application/ReadModel/NightlyPriceView';
import { NightSpanFields } from '@Contexts/Listings/Domain/Listing/NightSpan';
import { Viewer } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/** What screens read of listings. Read models only: never an aggregate. */
export interface IListingQueries {
  /** The listing with this id, or undefined when there is none. */
  findView(id: string): Promise<ListingView | undefined>;
  /** Every listing of this host, whatever its state, the most recently created first. */
  listByHost(hostId: string): Promise<ListingView[]>;
  /**
   * Every listing of this host and every listing of the organisations named, whatever its state, the most recently created
   * first: what a signed-in account manages through its own listings and through the organisations it belongs to.
   */
  listMine(hostId: string, organisationIds: readonly string[]): Promise<ListingView[]>;
  /**
   * The nightly price of each night of a range, in date order, for a viewer who sees the listing (a published one
   * anyone sees, another state only its host and its organisation's members). Undefined for anyone else, as for an id
   * never used.
   */
  nightlyPrices(id: string, viewer: Viewer, span: NightSpanFields): Promise<NightlyPriceView[] | undefined>;
}
