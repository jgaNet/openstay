import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { CurrencyCode } from '@SharedKernel/Domain/Money';

import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { IExchangeRates } from '@Contexts/Booking/Application/Ports/IExchangeRates';
import { IListingRatings, ListingRatingView } from '@Contexts/Booking/Application/Ports/IListingRatings';
import { ISuspendedHosts } from '@Contexts/Booking/Application/Ports/ISuspendedHosts';
import { IDemoHosts } from '@Contexts/Booking/Application/Ports/IDemoHosts';
import { ITesters } from '@Contexts/Booking/Application/Ports/ITesters';
import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import {
  CANCELLATION_ORDER,
  centreOf,
  Search,
  SearchArea,
  SearchFilters,
  SearchSort,
  SearchTravel,
  Stay,
} from '@Contexts/Booking/Domain/Search/Search';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { ITravelTimes } from '@Contexts/Booking/Application/Ports/ITravelTimes';
import { stayPricesOf } from '@Contexts/Booking/Application/StayPricesOf';
import { ExchangeRateTable } from '@SharedKernel/Domain/ExchangeRate';
import { staysOnArrivalDays } from '@Contexts/Booking/Domain/Quote/ArrivalDays';
import { stayWithinWindow } from '@Contexts/Booking/Domain/Quote/BookingWindow';
import { DAY_MS, nightOf } from '@Contexts/Booking/Domain/Night';
import {
  adviceOf,
  directionsLink,
  estimateJourney,
  TravelAdvice,
} from '@Contexts/Booking/Domain/Search/TravelEstimate';
import { TravelTimesNotConfigured } from '@Contexts/Booking/Domain/Search/SearchExceptions';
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
  /** `true` finds only the listings whose price for the stay has a discount; a search with dates only. */
  deals?: unknown;
  /** A language's ISO 639-1 code: only the listings written in it, their own text or a translation their host gave. */
  writtenIn?: unknown;
  sort?: unknown;
  /** The point a journey starts from, `latitude,longitude` (ADR 175). */
  travelFrom?: unknown;
  /** The longest journey kept, in minutes, from 1 to 240. */
  travelMinutes?: unknown;
  /** `driving` (the default), `cycling` or `walking`. */
  travelMode?: unknown;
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
  /** With a journey searched, how many minutes it takes to the listing, as the travel-time service answers it (ADR 175) or estimated (ADR 178). */
  travelMinutes?: number;
  /** With a journey searched, whether its minutes are estimated from the distance and the surroundings, no road service being configured. */
  travelEstimated?: boolean;
  /** With a journey searched, what to check on the way, from the listing's surroundings (ADR 178). */
  travelAdvice?: TravelAdvice[];
  /** With a journey searched, the way there on Google Maps, to time it to the minute. */
  travelDirections?: string;
};

/** A journey to a listing: its minutes, whether they are estimated, and what to check. */
interface Journey {
  minutes: number;
  estimated: boolean;
  advice: TravelAdvice[];
}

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
    private readonly stayPrices: IStayPrices,
    private readonly travelTimes: ITravelTimes,
    private readonly testers: ITesters,
  ) {
    super(listings);
  }

  async execute(query: SearchListingsQuery, context: ExecutionContext): Promise<IResult<SearchAnswer>> {
    const search = Search.create(query, query.settings === undefined ? undefined : await this.queries.settingNames());
    if (search.isFailure()) return Result.fail(search.error);
    const display = displayCurrency(query.display);
    if (display.isFailure()) return Result.fail(display.error);

    const { city, area, region, guests, stay, filters, sort, examples, travel } = search.data.value;
    // A stay's price is asked of Pricing only when the search needs it: to keep the deals, or to sort by price.
    const pricesStay = stay !== null && (filters.deals || sort === 'price');
    const found = await this.queries.findPublished(
      { city, area, region },
      guests,
      filters,
      // Asked in the language a search keeps, Listings answers each listing in it when it has it (ADR 85): the others are left out.
      filters.writtenIn ?? query.acceptLanguage ?? null,
    );
    // A suspended host's listings are left out of the search, whatever the place (request 66).
    const suspended = await this.suspended.suspendedAmong(found.map(listing => listing.hostId));
    // A demo host's listings are examples: left out by default, and the only ones found when the search asks for them.
    const demo = await this.demoHosts.demoAmong(found.map(listing => listing.hostId));
    // A test host's listings are found by test accounts only, and a test account finds every listing (ADR 212).
    const caller = context.auth.subjectId;
    const tested = await this.testers.testersAmong([
      ...found.map(listing => listing.hostId),
      ...(caller ? [caller] : []),
    ]);
    const tester = caller !== undefined && tested.has(caller);
    const visible = found.filter(
      listing =>
        !suspended.has(listing.hostId) &&
        (tester || !tested.has(listing.hostId)) &&
        demo.has(listing.hostId) === (examples === 'only') &&
        keptByTerms(listing, filters),
    );
    const at = this.clock();
    const free = stay ? await this.freeForStay(visible, stay, at) : visible;
    const priced = pricesStay ? await this.pricedForStay(free, stay, guests, at) : new Map<string, StayPrice>();
    const dealt = filters.deals ? free.filter(listing => priced.get(listing.id)?.discounted === true) : free;
    // A timetable's journey leaves at a time: the morning of the arrival day when the search has one, now otherwise (Akoste's one clock).
    const departAt = stay ? new Date(Math.max(stay.checkIn.getTime() + MORNING_MS, at.getTime())) : at;
    const journeys = travel ? await this.journeysTo(dealt, travel, departAt) : null;
    if (journeys?.isFailure()) return Result.fail(journeys.error);
    const minutes = journeys?.data ?? null;
    const listings = minutes ? dealt.filter(listing => minutes.has(listing.id)) : dealt;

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
          ...(minutes && travel ? journeyFields(minutes.get(listing.id) as Journey, travel, listing) : {}),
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
    return Result.ok({ listings: await this.ordered(rated, sort, priced, area), order: sort });
  }

  /** The listings in the order asked: the port's, by rating, by price (the stay's when priced) or by distance from the area's centre. */
  private async ordered(
    listings: SearchedListing[],
    sort: SearchSort,
    priced: Map<string, StayPrice>,
    area: SearchArea | null,
  ): Promise<SearchedListing[]> {
    if (sort === 'rating') return byRating(listings);
    // With a journey, the nearest is the quickest to reach; otherwise the closest to the centre of the area.
    if (sort === 'distance' && listings.some(listing => listing.travelMinutes !== undefined))
      return byPrice(listings, listing => listing.travelMinutes ?? null);
    if (sort === 'distance' && area) return byDistance(listings, centreOf(area));
    if (sort !== 'price') return listings;
    const rates = await this.exchangeRates.rates();
    return byPrice(listings, listing => {
      const amount = priced.get(listing.id)?.total ?? listing.nightlyPrice;
      return inEuros(amount, listing.currency, rates);
    });
  }

  /**
   * What each listing's stay costs as a quote would state it at this moment (Pricing's lines, the cleaning fee, the tourist tax),
   * and whether Pricing discounted it; a listing Pricing does not price is left without one.
   */
  private async pricedForStay(
    listings: ListingTerms[],
    stay: Stay,
    guests: number,
    at: Date,
  ): Promise<Map<string, StayPrice>> {
    const prices = new Map<string, StayPrice>();
    const checkIn = isoDay(stay.checkIn);
    const checkOut = isoDay(stay.checkOut);
    for (const listing of listings) {
      const nights = Array.from({ length: stay.nights }, (_, i) =>
        isoDay(new Date(stay.checkIn.getTime() + i * DAY_MS)),
      );
      const lines = await stayPricesOf(
        this.stayPrices,
        listing,
        { nights, checkIn, checkOut, guests, children: 0, city: listing.city, touristTax: listing.touristTax },
        at,
        null,
      );
      if (lines.isFailure()) continue;
      const fromPricing = lines.data.lines.reduce((sum, line) => sum + line.amount, 0);
      prices.set(listing.id, {
        total: listing.free ? 0 : fromPricing + listing.cleaningFee + lines.data.touristTax,
        discounted: lines.data.lines.some(line => line.amount < 0),
      });
    }
    return prices;
  }

  /**
   * The minutes of the journey to each placed listing within the time asked, as the travel-time service answers them; a listing
   * with no place, or none it finds a way to, or farther, is not kept. No service, or none that answers, refuses the search.
   */
  private async journeysTo(
    listings: ListingTerms[],
    travel: SearchTravel,
    departAt: Date,
  ): Promise<IResult<Map<string, Journey>>> {
    const placed = listings.filter(listing => listing.location);
    const points = placed.map(listing => listing.location as { latitude: number; longitude: number });
    // Asked even with nothing to place: a server with no service refuses every search by journey the same way.
    const answered = await this.travelTimes.minutesFrom(travel.from, points, {
      mode: travel.mode,
      within: travel.minutes,
      departAt,
    });
    const within = new Map<string, Journey>();
    // No road service configured: the road is estimated from the distance and the surroundings, a train never (ADR 178).
    if (answered.isFailure() && answered.error instanceof TravelTimesNotConfigured && travel.mode !== 'transit') {
      const mode = travel.mode;
      placed.forEach((listing, i) => {
        const estimate = estimateJourney(kilometresBetween(travel.from, points[i]), mode, listing.settings);
        if (estimate.minutes <= travel.minutes) within.set(listing.id, { ...estimate, estimated: true });
      });
      return Result.ok(within);
    }
    if (answered.isFailure()) return Result.fail(answered.error);
    placed.forEach((listing, i) => {
      const minutes = answered.data[i];
      if (minutes !== null && minutes !== undefined && minutes <= travel.minutes)
        within.set(listing.id, { minutes, estimated: false, advice: adviceOf(listing.settings, travel.mode) });
    });
    return Result.ok(within);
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

/** A stay's price as a search reads it: its total, in the listing's currency, and whether a discount lowered it. */
interface StayPrice {
  total: number;
  discounted: boolean;
}

const isoDay = (day: Date) => day.toISOString().slice(0, 10);

/** When a journey to a stay leaves, after the start of its arrival day: nine in the morning, UTC. */
const MORNING_MS = 9 * 60 * 60 * 1000;

/** An amount in euros at the rates of the moment, to compare prices in several currencies; `null` when either has no rate. */
function inEuros(amount: number, currency: string, rates: ExchangeRateTable): number | null {
  if (currency === 'EUR') return amount;
  return indicativeOf(amount, currency, 'EUR', rates)?.amount ?? null;
}

/** The lowest price first, the listings with no comparable price last; the same prices keep the order they came in. */
function byPrice(listings: SearchedListing[], price: (listing: SearchedListing) => number | null): SearchedListing[] {
  const keyed = listings.map(listing => ({ listing, price: price(listing) }));
  return keyed
    .sort((a, b) => (a.price === null ? (b.price === null ? 0 : 1) : b.price === null ? -1 : a.price - b.price))
    .map(each => each.listing);
}

/** The nearest first from the point, the listings with no place last; the same distances keep the order they came in. */
function byDistance(listings: SearchedListing[], from: { latitude: number; longitude: number }): SearchedListing[] {
  return byPrice(listings, listing => (listing.location ? kilometresBetween(from, listing.location) : null));
}

/** The great-circle distance between two points, in kilometres. */
export function kilometresBetween(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * Whether a listing passes the filters its terms answer: booked at once when the search asks for it, a cancellation policy no
 * stricter than the one asked, verified when asked. The filters remove listings and never reorder them.
 */
function keptByTerms(listing: ListingTerms, filters: SearchFilters): boolean {
  if (filters.instant && listing.bookingMode !== 'instant') return false;
  if (filters.verified && !listing.verified) return false;
  if (filters.writtenIn && listing.language !== filters.writtenIn) return false;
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

/** What a found listing says of its journey: its minutes, whether estimated, what to check, and the way there on a map. */
function journeyFields(journey: Journey, travel: SearchTravel, listing: ListingTerms) {
  return {
    travelMinutes: journey.minutes,
    travelEstimated: journey.estimated,
    travelAdvice: journey.advice,
    travelDirections: directionsLink(
      travel.from,
      listing.location as NonNullable<ListingTerms['location']>,
      travel.mode,
    ),
  };
}
