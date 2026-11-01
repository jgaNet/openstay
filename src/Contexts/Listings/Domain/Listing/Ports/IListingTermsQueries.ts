import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';

/**
 * A listing's terms as another context reads them, in Listings' own words: what a stay at it costs, under which
 * conditions and between which nights, with its host and its state, and nothing that would let the reader change it.
 */
export interface ListingTermsRecord {
  id: string;
  hostId: string;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
  status: ListingStatus;
  minNights: number;
  maxNights: number;
  touristTax: number;
  bookingMode: string;
  houseRules: HouseRulesFields;
}

/**
 * The terms of one listing, asked for by id by a context that needs to know its host or its limits (Booking's
 * calendar, its search). It lives in Listings' Domain, beside IPublishedListingQueries, and its adapter sits in the
 * asking context's Infrastructure (docs/adr/0003-search-reads-listings-through-a-port.md).
 */
export interface IListingTermsQueries {
  /**
   * The terms of the listing with this id, when the caller sees it: a published listing anyone sees; a draft, a
   * suspended or an archived one only its host (seenBy). For anyone else it is undefined, as for an id never used.
   */
  visibleTerms(id: string, callerId: string | undefined): Promise<ListingTermsRecord | undefined>;
}
