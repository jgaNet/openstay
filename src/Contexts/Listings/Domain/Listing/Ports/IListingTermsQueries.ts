import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { NightSpanFields } from '@Contexts/Listings/Domain/Listing/NightSpan';
import { DiscountsFields } from '@Contexts/Listings/Domain/Listing/Discounts';
import { BookingWindowFields } from '@Contexts/Listings/Domain/Listing/BookingWindow';
import { ArrivalDaysFields } from '@Contexts/Listings/Domain/Listing/ArrivalDays';
import { NightlyPrice } from '@Contexts/Listings/Domain/Listing/Season';
import { Viewer } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/**
 * A listing's terms as another context reads them, in Listings' own words: what a stay at it costs, under which
 * conditions and between which nights, with its host, its organisation and its state, and nothing that would let the
 * reader change it.
 */
export interface ListingTermsRecord {
  id: string;
  hostId: string;
  /** The organisation the listing belongs to, or null while its host keeps it alone. */
  organisationId: string | null;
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
  discounts: DiscountsFields;
  /** How soon a stay may start (the notice) and how far ahead (the advance), in days. */
  bookingWindow: BookingWindowFields;
  arrivalDays: ArrivalDaysFields;
}

/**
 * The terms of one listing, asked for by id by a context that needs to know its host or its limits (Booking's
 * calendar, its search). It lives in Listings' Domain, beside IPublishedListingQueries, and its adapter sits in the
 * asking context's Infrastructure (docs/adr/0003-search-reads-listings-through-a-port.md).
 */
export interface IListingTermsQueries {
  /**
   * The terms of the listing with this id, when the viewer sees it: a published listing anyone sees; a draft, a
   * suspended or an archived one only its host and the members of its organisation (seenBy). For anyone else it is
   * undefined, as for an id never used.
   */
  visibleTerms(id: string, viewer: Viewer): Promise<ListingTermsRecord | undefined>;

  /**
   * The listings this host hosts, whatever their state (draft, published, suspended, archived).
   *
   * ORDER — part of the answer: by id. Whoever answers keeps it, and the caller never sorts.
   */
  hostedBy(hostId: string): Promise<ListingTermsRecord[]>;

  /**
   * The price of each night of a range, in date order, when the caller sees the listing (the rule of visibleTerms):
   * a night a season covers is priced by that season, any other by the listing's nightly price. Undefined otherwise.
   */
  visibleNightlyPrices(id: string, viewer: Viewer, span: NightSpanFields): Promise<NightlyPrice[] | undefined>;
}
