import { AmenityName } from '@SharedKernel/Domain';

import { BookingWindowTerms } from '@Contexts/Booking/Domain/BookingWindow';
import { ArrivalDaysTerms } from '@Contexts/Booking/Domain/ArrivalDays';
import { HouseRules } from '@Contexts/Booking/Domain/HouseRules';
import { NightPrice, StayDiscounts } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * A listing's terms as Booking reads them, in Booking's words: what a stay at it would cost, under which
 * conditions, between which nights, and who hosts it. Booking owns this shape; the adapter that answers it
 * translates from Listings.
 */
export interface ListingTerms {
  id: string;
  hostId: string;
  /** The organisation the listing belongs to, or undefined while its host keeps it alone (docs/adr/0025-collaborators-and-permissions.md). */
  organisationId: string | undefined;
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
  /** The weekly and the monthly discount as the listing states them now: a quote copies them when it is given. */
  discounts: StayDiscounts;
  /** How soon a stay may start and how far ahead, as the listing states them now: a quote copies them when it is given. */
  bookingWindow: BookingWindowTerms;
  /** The weekdays a stay may start on and end on, as the listing states them now: a quote copies them when it is given. */
  arrivalDays: ArrivalDaysTerms;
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
  /** The box a listing's place must be in, its edges included. A listing with no place is left out. Absent, none. */
  area?: Area;
}

/** A box on the map, in degrees: a southern and a northern latitude, a western and an eastern longitude. */
export interface Area {
  south: number;
  west: number;
  north: number;
  east: number;
}

/**
 * The listings Booking reads, owned by Booking and answered by an adapter over Listings' read side
 * (docs/adr/0003-search-reads-listings-through-a-port.md).
 */
export interface IListingTerms {
  /**
   * The published listings of this city, matched whatever its case, when a city is named (none, an area alone), that
   * take at least this many guests, that lie in the area when one is given, and that pass the filters
   * (docs/adr/0013-search-filters-narrow-the-listings-at-the-port.md, docs/adr/0015-map-search-a-place-and-an-area.md).
   *
   * ORDER — part of the answer, the same for everyone and never bought: the lowest nightly price first; then
   * the listing published first; then by id. Whoever answers keeps this order, and the caller never sorts.
   * The contract test of the adapter proves it.
   */
  publishedIn(city: string | undefined, guests: number, filters: ListingFilters): Promise<ListingTerms[]>;

  /**
   * The listing with this id, when the caller sees it: a published one anyone sees; a draft, a suspended or an
   * archived one only its host and the members of its organisation. For anyone else it is undefined, as for an id that was never used.
   */
  visibleTo(listingId: string, callerId: string | undefined): Promise<ListingTerms | undefined>;

  /**
   * The listings this host hosts, whatever their state.
   *
   * ORDER — part of the answer: by id. Whoever answers keeps this order, and the caller never sorts.
   */
  hostedBy(hostId: string): Promise<ListingTerms[]>;

  /**
   * The price of each night of the range from `from` up to the night before `to`, in date order, when the caller sees
   * the listing (the rule of visibleTo). A night a season covers is priced by that season; any other night by the
   * listing's nightly price. Undefined for anyone who does not see the listing.
   */
  visibleNightlyPrices(
    listingId: string,
    callerId: string | undefined,
    from: string,
    to: string,
  ): Promise<NightPrice[] | undefined>;
}
