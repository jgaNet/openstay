import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { CurrencyCode } from '@SharedKernel/Domain/Money';

import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { IExchangeRates } from '@Contexts/Booking/Application/Ports/IExchangeRates';
import { IListingRatings, ListingRatingView } from '@Contexts/Booking/Application/Ports/IListingRatings';
import { ISuspendedHosts } from '@Contexts/Booking/Application/Ports/ISuspendedHosts';
import { IDemoHosts } from '@Contexts/Booking/Application/Ports/IDemoHosts';
import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { CANCELLATION_ORDER, Search, SearchFilters, SearchSort, Stay } from '@Contexts/Booking/Domain/Search/Search';
import { staysOnArrivalDays } from '@Contexts/Booking/Domain/Quote/ArrivalDays';
import { stayWithinWindow } from '@Contexts/Booking/Domain/Quote/BookingWindow';
import { nightOf } from '@Contexts/Booking/Domain/Night';
import {
  displayCurrency,
  IndicativeNightlyPrice,
  indicativeOf,
} from '@Contexts/Booking/Domain/Indicative/IndicativePrice';

/** What a traveller gave: the raw values of the search, validated by Search. */
export type SearchListingsQuery = {
  city?: unknown;
  south?: unknown;
  west?: unknown;
  north?: unknown;
  east?: unknown;
  /** A region or a département, by its ISO 3166-2 code (`FR-BRE`, `FR-29`): the listings whose address's postal code is in it. */
  region?: unknown;
  checkIn?: unknown;
  checkOut?: unknown;
  guests?: unknown;
  maxPrice?: unknown;
  currency?: unknown;
  /** The currency the nightly prices are also shown in, indicatively (feature 88); none shows no indicative price. */
  display?: unknown;
  amenities?: unknown;
  /** Comma-separated settings a listing must all have (ADR 122). */
  settings?: unknown;
  pets?: unknown;
  /** `true` finds only the listings hosted for free (the free-hosting storm). */
  free?: unknown;
  /** `true` finds only the event venues (the event-venues storm). */
  venues?: unknown;
  /** One event, as `GET /event-types` lists them: only the venues that take it (the event-venues storm). */
  eventType?: unknown;
  /** `true` finds only the listings booked at once, without a request to the host. */
  instant?: unknown;
  /** `flexible` or `moderate`: the strictest cancellation policy kept. */
  cancellation?: unknown;
  /** `true` finds only the listings an administrator verified. */
  verified?: unknown;
  /** The lowest overall rating kept, from 1 to 5; the listings with no published review are left out. */
  minRating?: unknown;
  sort?: unknown;
  /** `only` finds the example listings (a demo host's) and nothing else; not given, they are left out. */
  example?: unknown;
  /** The reader's `Accept-Language` header, or none: each listing's title and description are in the language it matches best (ADR 85). */
  acceptLanguage?: string | null;
};

/**
 * A listing a search finds: what the listing is, and its rating as of the day of the search, `null` with no published review (ADR 61). When
 * the search asks for a `display` currency other than the listing's, it carries the nightly price shown in it, indicatively (feature 88).
 * `example` says its host is a demo account: nobody quotes, holds or books it, and a search finds it only when it asks for examples.
 */
export type SearchedListing = ListingTerms & {
  rating: ListingRatingView | null;
  example: boolean;
  indicative?: IndicativeNightlyPrice;
};

/** What a search answers: the listings it finds, in the order asked, and that order, which the answer states (ADR 64). */
export interface SearchAnswer {
  listings: SearchedListing[];
  order: SearchSort;
}

/**
 * The published listings of a place (a city, an area of the map, or both) that take the guests, pass the filters, take a stay of this many nights, and can
 * give every night of the stay, in the order the port states, or by rating when the search asks for it (ADR 64). A search that makes no
 * sense is a refusal. Each listing it finds carries its rating, which Reviews states (ADR 61); sorting changes only the order.
 */
export class SearchListingsQueryHandler extends QueryHandler<
  IListingTerms,
  SearchListingsQuery,
  IResult<SearchAnswer>
> {
  constructor(
    listings: IListingTerms,
    private readonly calendars: IListingCalendars,
    private readonly ratings: IListingRatings,
    private readonly clock: Clock,
    private readonly suspended: ISuspendedHosts,
    private readonly exchangeRates: IExchangeRates,
    private readonly demoHosts: IDemoHosts,
  ) {
    super(listings);
  }

  async execute(query: SearchListingsQuery, _: ExecutionContext): Promise<IResult<SearchAnswer>> {
    const search = Search.create(query, query.settings === undefined ? undefined : await this.queries.settingNames());
    if (search.isFailure()) return Result.fail(search.error);
    const display = displayCurrency(query.display);
    if (display.isFailure()) return Result.fail(display.error);

    const { city, area, region, guests, stay, filters, sort, examples } = search.data.value;
    const found = await this.queries.findPublished(
      { city, area, region },
      guests,
      filters,
      query.acceptLanguage ?? null,
    );
    // A suspended host's listings are left out of the search, whatever the place (request 66).
    const suspended = await this.suspended.suspendedAmong(found.map(listing => listing.hostId));
    // A demo host's listings are examples: left out by default, and the only ones found when the search asks for them.
    const demo = await this.demoHosts.demoAmong(found.map(listing => listing.hostId));
    const visible = found.filter(
      listing =>
        !suspended.has(listing.hostId) &&
        demo.has(listing.hostId) === (examples === 'only') &&
        keptByTerms(listing, filters),
    );
    const at = this.clock();
    const listings = stay ? await this.freeForStay(visible, stay, at) : visible;

    const ratings = await this.ratings.findRatings(
      listings.map(listing => listing.id),
      dayOf(at),
    );
    const rates = display.data === null ? {} : await this.exchangeRates.rates();
    const rated = listings
      .filter(listing => keptByRating(ratings.get(listing.id) ?? null, filters.minRating))
      .map(listing => {
        const indicative = indicativeOf(listing.nightlyPrice, listing.currency, display.data, rates);
        return {
          ...listing,
          rating: ratings.get(listing.id) ?? null,
          example: demo.has(listing.hostId),
          ...(indicative
            ? {
                indicative: {
                  currency: display.data as CurrencyCode,
                  nightlyPrice: indicative.amount,
                  rate: indicative.rate,
                },
              }
            : {}),
        };
      });
    return Result.ok({ listings: sort === 'rating' ? byRating(rated) : rated, order: sort });
  }

  /** The listings of the search that can give every night of the stay, in the order they came. */
  private async freeForStay(listings: ListingTerms[], stay: Stay, at: Date): Promise<ListingTerms[]> {
    const free: ListingTerms[] = [];
    for (const listing of listings) {
      if (stay.nights < listing.minNights || stay.nights > listing.maxNights) continue;
      if (stayWithinWindow(listing.bookingWindow, nightOf(stay.checkIn), at).isFailure()) continue;
      if (staysOnArrivalDays(listing.arrivalDays, nightOf(stay.checkIn), nightOf(stay.checkOut)).isFailure()) continue;
      if (await this.calendars.canGiveEveryNight(listing.id, stay, at)) free.push(listing);
    }
    return free;
  }
}

/**
 * Whether a listing passes the filters its terms answer: booked at once when the search asks for it, a cancellation policy no
 * stricter than the one asked, verified when asked. The filters remove listings and never reorder them.
 */
function keptByTerms(listing: ListingTerms, filters: SearchFilters): boolean {
  if (filters.instant && listing.bookingMode !== 'instant') return false;
  if (filters.verified && !listing.verified) return false;
  if (filters.cancellation) {
    const kept = CANCELLATION_ORDER.indexOf(filters.cancellation);
    const policy = CANCELLATION_ORDER.indexOf(listing.cancellationPolicy as (typeof CANCELLATION_ORDER)[number]);
    if (policy < 0 || policy > kept) return false;
  }
  return true;
}

/** Whether a listing's rating reaches the lowest one asked: with none asked, every listing; with one, never an unrated listing. */
function keptByRating(rating: ListingRatingView | null, minRating: number | null): boolean {
  return minRating === null || (rating !== null && rating.overall >= minRating);
}

/**
 * The highest rating first, by `overall`, and the unrated last. Listings with the same overall, and the unrated among themselves,
 * keep the order they came in, as the sort is stable: the order a search gives without `sort` (ADR 64).
 */
function byRating(listings: SearchedListing[]): SearchedListing[] {
  return [...listings].sort((a, b) => {
    if (a.rating === null || b.rating === null) return a.rating === null ? (b.rating === null ? 0 : 1) : -1;
    return b.rating.overall - a.rating.overall;
  });
}
