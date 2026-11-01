import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { AmenityName } from '@SharedKernel/Domain';

import { HouseRulesFields } from '@Contexts/Listings/Domain/Listing/HouseRules';
import { DiscountsFields } from '@Contexts/Listings/Domain/Listing/Discounts';
import { BookingWindowFields } from '@Contexts/Listings/Domain/Listing/BookingWindow';
import { ArrivalDaysFields } from '@Contexts/Listings/Domain/Listing/ArrivalDays';

/**
 * A published listing as another context reads it, in Listings' own words: its terms and its state, and
 * nothing that would let the reader change it.
 */
export interface PublishedListing {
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
 * What a caller narrows the published listings by. A listing that does not pass it is left out; the order is kept.
 */
export interface PublishedListingFilters {
  /** The highest nightly price, in cents. Absent, no price is a limit. */
  maxNightlyPrice?: number;
  /** Each of these, a listing must have. Empty, none is required. */
  amenities: readonly AmenityName[];
  /** When true, a listing must allow pets (its house rules). */
  pets: boolean;
  /**
   * The box a listing's place must be in, its edges included, in degrees. A listing with no place is left out.
   * Absent, no area is asked for.
   */
  area?: PublishedArea;
}

/** A box on the map, in degrees: a southern and a northern latitude, a western and an eastern longitude. */
export interface PublishedArea {
  south: number;
  west: number;
  north: number;
  east: number;
}

/**
 * The read side Booking's search is answered from (docs/adr/0003-search-reads-listings-through-a-port.md).
 * It lives in Listings' Domain because Infrastructure of another context may read a context's Domain and
 * not its Application; the adapter over it sits in Booking's Infrastructure.
 */
export interface IPublishedListingQueries {
  /**
   * The published listings that take at least this many guests and pass the filters, in this order: the lowest
   * nightly price first, then the one published first, then by id. When a city is given, only the listings of that
   * city are answered, matched whatever its case; when none is, the city is not asked (an area alone). The order is
   * part of the answer: a caller relies on it and never sorts.
   */
  publishedIn(city: string | undefined, guests: number, filters: PublishedListingFilters): Promise<PublishedListing[]>;
}
