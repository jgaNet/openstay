import { HouseRules } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';
import { VenueTerms } from '@Contexts/Booking/Domain/Quote/Quote';
import { SearchArea, SearchFilters } from '@Contexts/Booking/Domain/Search/Search';
import { SearchRegion } from '@Contexts/Booking/Domain/Search/Region';

/**
 * Where a search looks: a city (trimmed, whatever its case), an area of the map (its edges inclusive), a region (the listings of its
 * country whose postal code starts with one of its prefixes), or several of them; each one given narrows the search.
 */
export interface SearchPlace {
  city: string | null;
  area: SearchArea | null;
  region?: SearchRegion | null;
}

/** A listing as Booking reads it: what a traveller reads of it, and what Booking decides with. Booking's own words, not Listings' aggregate. */
export interface ListingTerms {
  id: string;
  hostId: string;
  /** The organisation the listing belongs to, or null while it belongs to none: its owner and members act on it (ADR 27). */
  organisationId: string | null;
  /** The title in `language`: the listing's own when `language` is its default, the translation's otherwise (Listings' rule, ADR 85). */
  title: string;
  /** The description in `language`; `''` until one was written. */
  description: string;
  /** The language the title and the description are in: the best match for the reader's `Accept-Language`, else the default. */
  language: string;
  /** The language the listing's own title and description are in. */
  defaultLanguage: string;
  city: string;
  /** The ISO 3166-1 alpha-2 code of the country the listing is in: a search shows it, and nothing else follows from it. */
  country: string;
  capacity: number;
  /** The listing's own nightly price, in cents: what each night costs unless a season prices it (Pricing's, ADR 45). */
  nightlyPrice: number;
  /** Whether the host hosts for free (the free-hosting storm): no price is asked, the nightly price reads 0, and no stay costs anything. */
  free: boolean;
  /** The longest free stay the host takes, in nights, while free; `null` while the listing is paid. */
  freeMaxNights: number | null;
  /** Whether the host of a free listing asks the traveller for a card verified at the provider, never charged. */
  freeCardRequired: boolean;
  /** What the listing is as an event venue: let by the day, on request, its guests the people it receives (the event-venues storm). */
  venue: VenueTerms | null;
  cleaningFee: number;
  /** The currency every amount of the listing is in, ISO 4217: a quote is in it, and the booking made from it (ADR 86). */
  currency: string;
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
  /** Where the listing is and what kind of place it is (ADR 122): a search shows them, and nothing else follows. */
  settings: string[];
  /** The fewest days of notice a stay needs and how many days ahead it may start: a quote and a search refuse a stay outside it. */
  bookingWindow: { minNoticeDays: number; maxAdvanceDays: number };
  /** The weekdays a stay may start on and may end on, each a list of `monday` … `sunday`: a quote and a search refuse the rest. */
  arrivalDays: { checkInDays: string[]; checkOutDays: string[] };
  /** Whether an administrator verified the listing, and it has not changed its address since: a search shows it, and nothing else follows (feature 70). */
  verified: boolean;
  /** When the listing was verified, ISO 8601; `null` while it is not verified. */
  verifiedAt: string | null;
  /** The photos of the listing, in the host's order, the first the cover: a search shows them, and nothing else follows (feature listing-photos). */
  photos: ListingPhotoTerms[];
  /**
   * Where the listing is on the map, in degrees, as anyone reads it, or null until it is placed: a search shows it so that a map can
   * show it, and nothing else follows (the establishment-location storm). It is Listings' public point (ADR 115), read as Listings
   * answers it: a home moved from the point its host set by at most `withinMetres`, a unit of a room type exactly (`withinMetres` 0).
   */
  location: { latitude: number; longitude: number; withinMetres: number } | null;
}

/** A photo as a search shows it: where it is read, what it is, when it was added; never its bytes (feature listing-photos). */
export interface ListingPhotoTerms {
  id: string;
  url: string;
  type: string;
  size: number;
  addedAt: string;
}

/**
 * The listings Booking reads, asked of Listings through this port, which Booking owns (ADR 4, ADR 5).
 *
 * Contracts: `findPublished` answers the published listings of the place (a city, whatever its case, and an area, its
 * edges inclusive, where a listing with no location is never in an area) that take that many guests and pass the filters (a currency, a highest nightly price in the search's currency, every amenity named, every setting named, pets when asked; ADR 15, ADR 86, ADR 122), in the
 * stated order, the same for everyone — by currency, in the order of its code (ADR 86), then the lowest nightly price first, then the listing first published, then by
 * id. The filters remove listings and never reorder them. The order is kept by the answer, not by the caller: the
 * search never sorts what the port returns, and the contract test of the adapter holds it to this order.
 *
 * `findById` answers the listing with that id in whatever state it is, or null when there is none. A quote reads the
 * listing's terms through it, and freezes them: the terms are plain values the quote keeps, not a reference (ADR 6).
 * A booking reads the listing's booking mode through it the same way, and keeps what it decided. What a stay costs is not
 * here: a quote asks Pricing for its price lines through `IStayPrices` (ADR 45).
 *
 * Every answer carries the listing's booking window (ADR 20): the notice a stay needs and how far ahead it may start,
 * which a quote and a search read; whether a stay is inside it is Booking's, decided in `stayWithinWindow`.
 *
 * Every answer carries the listing's arrival days (ADR 21): the weekdays a stay may start on and end on, which a quote
 * and a search read; whether a stay's dates fall on them is Booking's, decided in `staysOnArrivalDays`.
 */
/**
 * A stay's arrival at a listing, read in the listing's own time zone (tz database): when the check-in day begins, when the
 * traveller arrives (the check-in day at the hour the house rules they accepted let them arrive from), when the day before begins
 * (the instructions are theirs from then), what a traveller needs to get in, `null` until its host side writes it, and the host's
 * local tips, `null` until written. Private: Booking gives both to the traveller of a paid booking only, from the day before the
 * arrival.
 */
export interface ListingArrival {
  timeZone: string;
  dayStarts: Date;
  arrivesAt: Date;
  instructionsFrom: Date;
  instructions: string | null;
  localTips: string | null;
}

export interface IListingTerms {
  /**
   * `acceptLanguage` is the reader's `Accept-Language` header as it came, or none: Listings answers each listing's title and
   * description in the language it matches best, the default when none does. The order and the filters do not depend on it.
   */
  findPublished(
    place: SearchPlace,
    guests: number,
    filters: SearchFilters,
    acceptLanguage?: string | null,
  ): Promise<ListingTerms[]>;
  findById(listingId: string): Promise<ListingTerms | null>;
  /** The names of the list of settings as Listings has it now (ADR 124): the shared list, then the ones administrators accepted. */
  settingNames(): Promise<string[]>;
  /**
   * Every listing the host has, in whatever state it is, ordered by id, the same for every caller. A host's dashboard reads
   * them to find the nights and bookings of each one (ADR 24).
   */
  findByHost(hostId: string): Promise<ListingTerms[]>;
  /**
   * The arrival of a stay at the listing, from its check-in day (YYYY-MM-DD) and the hour it may arrive from (HH:MM), in the
   * listing's time zone; `null` for a listing that is not there.
   */
  arrivalOf(listingId: string, checkIn: string, checkInFrom: string): Promise<ListingArrival | null>;
  /** The listing's time zone (tz database), in which its host reads a time told about it; `null` for a listing that is not there. */
  timeZoneOf(listingId: string): Promise<string | null>;
}
