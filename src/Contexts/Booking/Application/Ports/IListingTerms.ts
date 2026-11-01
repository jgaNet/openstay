import { IResult } from '@Architecture/Domain';

import { FoundListing } from '@Contexts/Booking/Application/ReadModel/FoundListing';
import { ListingTerms } from '@Contexts/Booking/Application/ReadModel/ListingTerms';
import { SearchAreaFields } from '@Contexts/Booking/Domain/Search/SearchArea';

/**
 * What a search asks Listings for: a city, an area or both (ADR 18), the guests and the filters (ADR 16). The filters and
 * the area only remove listings.
 */
export interface PublishedSearch {
  /** The city, when the search names one. */
  city?: string;
  /** The box the listings must be placed inside, its edges included, when the search gives one (ADR 18). */
  area?: SearchAreaFields;
  guests: number;
  /** The highest nightly price in cents, when given. */
  maxPrice?: number;
  /** The amenities every listing must offer; none when empty. */
  amenities: string[];
  /** Whether a listing must allow pets. */
  pets: boolean;
}

/**
 * The listings Booking reads from Listings: a port Booking owns, answered by an adapter over Listings' read ports
 * (ADR 4 and ADR 5). It carries two answers: the published listings of a search, and the terms of one listing whatever
 * its state, for its host's rule and its stay limits.
 */
export interface IListingTerms {
  /**
   * The published listings in the city, its case ignored (every city when none is named), placed inside the area when one
   * is given, that take at least `guests` guests and pass every filter, in that order. The order is stated here, once,
   * and kept by the adapter: the lowest nightly price first, then the listing first published, then by id. A search
   * never sorts what this port answers. The filters and the area only remove listings; a listing with no location is
   * never inside an area. A filter that Listings does not know (an amenity outside its list) is a failed result, not an
   * empty one.
   */
  findPublished(search: PublishedSearch): Promise<IResult<FoundListing[]>>;

  /**
   * The terms of the listing with this id, whatever its state, or null when none has it. `nights` are the nights whose
   * own price is wanted (ADR 19): the terms carry the price of each, in that order, and none when there are none.
   */
  findListing(id: string, nights?: string[]): Promise<ListingTerms | null>;

  /**
   * The terms of every listing the host has, whatever its state, in id order: the order a host's occupancy is answered in
   * (ADR 25). No night prices: a host's dashboard asks the calendar for its nights, not the terms.
   */
  findOfHost(hostId: string): Promise<ListingTerms[]>;
}
