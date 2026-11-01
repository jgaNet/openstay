import { AmenityName } from '@SharedKernel/Domain';

import { HouseRules } from '@Contexts/Booking/Domain/HouseRules';

/**
 * A listing's terms as Booking reads them, in Booking's words: what a stay at it would cost, under which
 * conditions, between which nights, and who hosts it. Booking owns this shape; the adapter that answers it
 * translates from Listings.
 */
export interface ListingTerms {
  id: string;
  hostId: string;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
  status: string;
  minNights: number;
  maxNights: number;
  touristTax: number;
  /** The house rules as the listing states them now: a quote copies them when it is given. */
  houseRules: HouseRules;
  /** How the listing confirms bookings: `instant`, at once, or `request`, when its host decides. */
  bookingMode: string;
}

/**
 * What a search narrows the listings by, in Booking's words. Each listing that does not pass it is left out; the
 * ones that pass keep their order. Nothing here sorts or adds a listing.
 */
export interface ListingFilters {
  /** The highest nightly price, in cents: a listing above it is left out. Absent, no price is a limit. */
  maxNightlyPrice?: number;
  /** Each of these, a listing must have. Empty, none is required. */
  amenities: readonly AmenityName[];
  /** When true, a listing must allow pets. */
  pets: boolean;
}

/**
 * The listings Booking reads, owned by Booking and answered by an adapter over Listings' read side
 * (docs/adr/0003-search-reads-listings-through-a-port.md).
 */
export interface IListingTerms {
  /**
   * The published listings of this city, matched whatever its case, that take at least this many guests and pass
   * the filters (docs/adr/0013-search-filters-narrow-the-listings-at-the-port.md).
   *
   * ORDER — part of the answer, the same for everyone and never bought: the lowest nightly price first; then
   * the listing published first; then by id. Whoever answers keeps this order, and the caller never sorts.
   * The contract test of the adapter proves it.
   */
  publishedIn(city: string, guests: number, filters: ListingFilters): Promise<ListingTerms[]>;

  /**
   * The listing with this id, when the caller sees it: a published one anyone sees; a draft, a suspended or an
   * archived one only its host. For anyone else it is undefined, as for an id that was never used.
   */
  visibleTo(listingId: string, callerId: string | undefined): Promise<ListingTerms | undefined>;
}
