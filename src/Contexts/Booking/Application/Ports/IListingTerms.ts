import { HouseRules } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';
import { SearchArea, SearchFilters } from '@Contexts/Booking/Domain/Search/Search';

/** Where a search looks: a city (trimmed, whatever its case), an area of the map (its edges inclusive), or both. */
export interface SearchPlace {
  city: string | null;
  area: SearchArea | null;
}

/** The price of one night, YYYY-MM-DD, in cents: a season's price for it, or the listing's nightly price where none prices it. */
export interface NightPrice {
  date: string;
  nightlyPrice: number;
}

/** A range of nights a caller asks the prices of: from the first night up to the day after the last (not included). */
export interface NightSpan {
  from: string;
  to: string;
}

/** A listing as Booking reads it: what a traveller reads of it, and what Booking decides with. Booking's own words, not Listings' aggregate. */
export interface ListingTerms {
  id: string;
  hostId: string;
  /** The organisation the listing belongs to, or null while it belongs to none: its owner and members act on it (ADR 27). */
  organisationId: string | null;
  title: string;
  city: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
  status: string;
  /** The shortest and the longest stay the listing takes, in nights. */
  minNights: number;
  maxNights: number;
  /** The city's tourist tax per guest and per night, in cents; 0 until the host declares it. */
  touristTax: number;
  /** `instant`, or `request` when a booking waits for the host to accept or decline it. */
  bookingMode: string;
  /** The house rules the listing states: a quote freezes them as they are when it is given. */
  houseRules: HouseRules;
  /** The weekly and the monthly discounts, each a whole percentage; 0 and 0 until the host sets them. */
  discounts: { weeklyPercent: number; monthlyPercent: number };
  /** The fewest days of notice a stay needs and how many days ahead it may start: a quote and a search refuse a stay outside it. */
  bookingWindow: { minNoticeDays: number; maxAdvanceDays: number };
  /** The weekdays a stay may start on and may end on, each a list of `monday` … `sunday`: a quote and a search refuse the rest. */
  arrivalDays: { checkInDays: string[]; checkOutDays: string[] };
  /** The price of each night of the span asked of `findById`, in date order; empty when no span is asked, as for a search. */
  nightlyPrices: NightPrice[];
}

/**
 * The listings Booking reads, asked of Listings through this port, which Booking owns (ADR 4, ADR 5).
 *
 * Contracts: `findPublished` answers the published listings of the place (a city, whatever its case, and an area, its
 * edges inclusive, where a listing with no location is never in an area) that take that many guests and pass the filters (a highest nightly price, every amenity named, pets when asked; ADR 15), in the
 * stated order, the same for everyone — the lowest nightly price first, then the listing first published, then by
 * id. The filters remove listings and never reorder them. The order is kept by the answer, not by the caller: the
 * search never sorts what the port returns, and the contract test of the adapter holds it to this order.
 *
 * `findById` answers the listing with that id in whatever state it is, or null when there is none. A quote reads the
 * listing's terms through it, and freezes them: the terms are plain values the quote keeps, not a reference (ADR 6).
 * A booking reads the listing's booking mode through it the same way, and keeps what it decided.
 *
 * `findById` with a span also answers the price of each night of it (ADR 18): a season's price where one prices the
 * night, the listing's nightly price where none does, in date order. A quote reads them to price each night of its stay,
 * and freezes them with the rest of the terms. Without a span the answer carries no nightly prices.
 *
 * Every answer carries the listing's discounts (ADR 19): the percentages the host declared, which a quote reads and
 * freezes; which discount a stay takes is Booking's, decided by the quote.
 *
 * Every answer carries the listing's booking window (ADR 20): the notice a stay needs and how far ahead it may start,
 * which a quote and a search read; whether a stay is inside it is Booking's, decided in `stayWithinWindow`.
 *
 * Every answer carries the listing's arrival days (ADR 21): the weekdays a stay may start on and end on, which a quote
 * and a search read; whether a stay's dates fall on them is Booking's, decided in `staysOnArrivalDays`.
 */
export interface IListingTerms {
  findPublished(place: SearchPlace, guests: number, filters: SearchFilters): Promise<ListingTerms[]>;
  findById(listingId: string, span?: NightSpan): Promise<ListingTerms | null>;
  /**
   * Every listing the host has, in whatever state it is, ordered by id, the same for every caller. Each carries no
   * nightly prices. A host's dashboard reads them to find the nights and bookings of each one (ADR 24).
   */
  findByHost(hostId: string): Promise<ListingTerms[]>;
}
