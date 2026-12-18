import { Exception, IResult, Result, ValueObject } from '@Architecture/Domain';
import { AMENITIES, AmenityName } from '@SharedKernel/Domain/Amenities';
import { SETTINGS } from '@SharedKernel/Domain/ListingSettings';
import { Currency } from '@SharedKernel/Domain/Money';

import {
  AreaEdgesPartial,
  DatesNotPaired,
  InvalidCoordinate,
  InvalidDate,
  InvalidGuests,
  InvalidMaxPrice,
  DealsNeedDates,
  DistanceNeedsAnArea,
  InvalidDealsFilter,
  InvalidFreeFilter,
  InvalidInstantFilter,
  InvalidMinRating,
  InvalidVerifiedFilter,
  InvalidWrittenIn,
  UnknownCancellationFilter,
  InvalidVenuesFilter,
  InvalidEventTypeFilter,
  InvalidPets,
  NoNight,
  SearchNeedsCity,
  SearchNeedsCityOrArea,
  SouthAboveNorth,
  UnknownExampleFilter,
  UnknownFilterAmenity,
  UnknownFilterSetting,
  UnknownRegion,
  UnknownSort,
  WestEastOfEast,
  InvalidTravelFrom,
  InvalidTravelMinutes,
  TravelPartial,
  UnknownTravelMode,
} from './SearchExceptions';
import { regionOf, SearchRegion } from './Region';
import { DAY_MS, parseDay } from '@Contexts/Booking/Domain/Night';

/** A stay: its check-in, its check-out (both UTC midnights) and its nights, from the first to the night before the last. */
export interface Stay {
  checkIn: Date;
  checkOut: Date;
  nights: number;
}

/**
 * What a search narrows the listings by. Each filter only removes listings and never reorders them: a highest
 * nightly price in cents (`null` when none is given), the amenities a listing must have every one of (none when
 * none is named), and whether it must allow pets (`false` filters nothing). A currency keeps only the listings priced in
 * it (`null` keeps every currency); the highest price is in the search's currency, the euro when none is given (ADR 86).
 */
export interface SearchFilters {
  currency: string | null;
  maxPrice: number | null;
  amenities: AmenityName[];
  /** The settings a listing must have every one of (ADR 122); none when none is named. */
  settings: string[];
  pets: boolean;
  /** Only the listings hosted for free (the free-hosting storm): `false`, the default, finds them with the others. */
  free: boolean;
  /** Only the event venues (the event-venues storm): `false`, the default, finds them with the homes. */
  venues: boolean;
  /** Only the venues that take this event (the event-venues storm); `null` filters nothing. */
  eventType: string | null;
  /** Only the listings booked at once, with no request for the host to accept: `false`, the default, finds both. */
  instant: boolean;
  /**
   * The strictest cancellation policy kept: `flexible` keeps the flexible listings, `moderate` the flexible and the moderate ones;
   * `null` keeps every policy.
   */
  cancellation: CancellationFilter | null;
  /** Only the listings an administrator verified (feature 70): `false`, the default, finds them with the others. */
  verified: boolean;
  /** The lowest overall rating kept, from 1 to 5 (ADR 61); a listing with no published review has none and is left out. `null` keeps every listing. */
  minRating: number | null;
  /** Only the listings whose price for the stay has a discount (ADR 175): a search with dates only. `false` keeps every listing. */
  deals: boolean;
  /**
   * Only the listings written in this language, ISO 639-1 (`en`): their own title and description, or a translation their host
   * gave (ADR 175). `null` keeps every listing.
   */
  writtenIn: string | null;
}

/** The cancellation policies a search may keep, from the most lenient: a listing is kept when its policy is no stricter. */
export const CANCELLATION_ORDER = ['flexible', 'moderate', 'strict'] as const;
export type CancellationFilter = 'flexible' | 'moderate';

/**
 * A box of the map, in degrees: its southern and northern latitudes and its western and eastern longitudes. Its
 * edges are inside it.
 */
export interface SearchArea {
  south: number;
  west: number;
  north: number;
  east: number;
}

/**
 * How a search orders the listings it finds: `default` is the order the port gives, and `rating` is the highest rating
 * first, with the unrated last (ADR 64); `price` the lowest price first (the whole stay's when the search has dates, the nightly
 * price otherwise; ADR 175); `distance` the nearest first, from the centre of the area searched, the listings with no place last.
 * Sorting only changes the order: it never finds other listings.
 */
export type SearchSort = 'default' | 'rating' | 'price' | 'distance';

/**
 * How a traveller goes from their point to a listing (ADR 175): by car, by bike, on foot, or by public transport — the trains and
 * coaches of the timetables (`transit`, ADR 176).
 */
export const TRAVEL_MODES = ['driving', 'cycling', 'walking', 'transit'] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];

/** The fastest a mode goes in a straight line, in km/h: the area around the point a journey of so many minutes cannot leave. */
export const TRAVEL_SPEEDS: Record<TravelMode, number> = { driving: 110, cycling: 25, walking: 6, transit: 250 };

/** The longest journey a search asks for, in minutes: four hours. */
export const TRAVEL_MINUTES_MAX = 240;

/**
 * A journey a search keeps the listings within (ADR 175): from a point, at most so many minutes, by a mode. The minutes are an
 * outside system's answer (`ITravelTimes`), never the search's own guess.
 */
export interface SearchTravel {
  from: { latitude: number; longitude: number };
  minutes: number;
  mode: TravelMode;
}

/**
 * Which listings a search finds by their hosts: `none`, the default, leaves out the example listings (those of a demo host), and
 * `only` finds them and nothing else. Either way the other filters apply the same.
 */
export type SearchExamples = 'none' | 'only';

/**
 * What a traveller asks for: a city, an area, a region, or several of them, a stay if one is given, the guests (1 when none is
 * given), the filters and the order. The city is `null` when the search names none; the area and the region likewise.
 */
export interface SearchDetails {
  city: string | null;
  area: SearchArea | null;
  /** A region, by its ISO 3166-2 code: the listings whose address's postal code is in it (`Region`). */
  region: SearchRegion | null;
  stay: Stay | null;
  guests: number;
  filters: SearchFilters;
  sort: SearchSort;
  examples: SearchExamples;
  /** The journey the listings are kept within, or `null`: with one and no area, the area is the one the journey cannot leave. */
  travel: SearchTravel | null;
}

const LATITUDE_MAX = 90;
const LONGITUDE_MAX = 180;

/**
 * A search that makes sense, validated as a whole. The city, if given, is trimmed and matched by the search whatever
 * its case; the area, if given, has all four edges, each a number of degrees in range, the south not above the north
 * and the west not east of the east; a search names a city, an area, or both. The dates are both given or neither, and
 * at least one night apart; the guests are at least 1; the highest price is a whole number of cents, 0 or more; each
 * amenity and each setting named is on its list, and the pets flag is true or false.
 */
export class Search extends ValueObject<SearchDetails> {
  static create(
    raw: {
      city?: unknown;
      south?: unknown;
      west?: unknown;
      north?: unknown;
      east?: unknown;
      region?: unknown;
      checkIn?: unknown;
      checkOut?: unknown;
      guests?: unknown;
      maxPrice?: unknown;
      currency?: unknown;
      amenities?: unknown;
      settings?: unknown;
      pets?: unknown;
      free?: unknown;
      venues?: unknown;
      eventType?: unknown;
      instant?: unknown;
      cancellation?: unknown;
      verified?: unknown;
      minRating?: unknown;
      deals?: unknown;
      writtenIn?: unknown;
      sort?: unknown;
      example?: unknown;
      travelFrom?: unknown;
      travelMinutes?: unknown;
      travelMode?: unknown;
    },
    /** The names of the list of settings as it stands (ADR 124): the shared list and the ones accepted since. */
    settingNames: readonly string[] = SETTINGS,
  ): IResult<Search> {
    const city = parseCity(raw.city);
    if (city.isFailure()) return city;

    const travel = parseTravel(raw);
    if (travel.isFailure()) return Result.fail(travel.error);
    const given = parseArea(raw);
    if (given.isFailure()) return given;
    // A journey of so many minutes cannot leave a box around its point: that box is the area searched when none is given.
    const area = given.data === null && travel.data !== null ? Result.ok(areaOfJourney(travel.data)) : given;
    const region = parseRegion(raw.region);
    if (region.isFailure()) return region;
    if (city.data === null && area.data === null && region.data === null)
      return Result.fail(new SearchNeedsCityOrArea());

    const stay = parseStay(raw.checkIn, raw.checkOut);
    if (stay.isFailure()) return stay;

    const guests = raw.guests === undefined ? 1 : raw.guests;
    if (!Number.isInteger(guests) || (guests as number) < 1) return Result.fail(new InvalidGuests(raw.guests));

    const filters = parseFilters(raw, settingNames);
    if (filters.isFailure()) return Result.fail(filters.error);

    const sort = parseSort(raw.sort);
    if (sort.isFailure()) return Result.fail(sort.error);
    // A distance is measured from a point: the centre of the area searched. A city alone has none the search knows.
    if (sort.data === 'distance' && area.data === null) return Result.fail(new DistanceNeedsAnArea());
    // A deal is a discount on a stay's price: with no dates there is no stay to price.
    if (filters.data.deals && stay.data === null) return Result.fail(new DealsNeedDates());

    const examples = parseExamples(raw.example);
    if (examples.isFailure()) return Result.fail(examples.error);

    return Result.ok(
      new Search({
        city: city.data,
        area: area.data,
        region: region.data,
        stay: stay.data,
        guests: guests as number,
        filters: filters.data,
        sort: sort.data,
        examples: examples.data,
        travel: travel.data,
      }),
    );
  }

  protected equalsValue(a: SearchDetails, b: SearchDetails): boolean {
    return (
      a.city === b.city &&
      a.region?.code === b.region?.code &&
      (a.area === null || b.area === null ? a.area === b.area : sameArea(a.area, b.area)) &&
      a.guests === b.guests &&
      (a.stay === null || b.stay === null
        ? a.stay === b.stay
        : a.stay.checkIn.getTime() === b.stay.checkIn.getTime() &&
          a.stay.checkOut.getTime() === b.stay.checkOut.getTime()) &&
      a.sort === b.sort &&
      a.examples === b.examples &&
      (a.travel === null || b.travel === null
        ? a.travel === b.travel
        : a.travel.from.latitude === b.travel.from.latitude &&
          a.travel.from.longitude === b.travel.from.longitude &&
          a.travel.minutes === b.travel.minutes &&
          a.travel.mode === b.travel.mode) &&
      a.filters.maxPrice === b.filters.maxPrice &&
      a.filters.currency === b.filters.currency &&
      a.filters.pets === b.filters.pets &&
      a.filters.free === b.filters.free &&
      a.filters.venues === b.filters.venues &&
      a.filters.eventType === b.filters.eventType &&
      a.filters.instant === b.filters.instant &&
      a.filters.cancellation === b.filters.cancellation &&
      a.filters.verified === b.filters.verified &&
      a.filters.minRating === b.filters.minRating &&
      a.filters.deals === b.filters.deals &&
      a.filters.writtenIn === b.filters.writtenIn &&
      a.filters.amenities.length === b.filters.amenities.length &&
      a.filters.amenities.every((name, i) => name === b.filters.amenities[i]) &&
      a.filters.settings.length === b.filters.settings.length &&
      a.filters.settings.every((name, i) => name === b.filters.settings[i])
    );
  }
}

/** Not given: no region. Given: a code of the list of regions, whatever its case; any other is refused. */
function parseRegion(raw: unknown): IResult<SearchRegion | null> {
  if (raw === undefined) return Result.ok(null);
  const region = typeof raw === 'string' ? regionOf(raw) : null;
  if (!region) return Result.fail(new UnknownRegion(raw));
  return Result.ok(region);
}

/** Not given: no city. Given: a city, trimmed; a blank one is refused. */
function parseCity(raw: unknown): IResult<string | null> {
  if (raw === undefined) return Result.ok(null);
  const city = typeof raw === 'string' ? raw.trim() : '';
  if (!city) return Result.fail(new SearchNeedsCity(raw));
  return Result.ok(city);
}

/**
 * Not given: no area. Given: all four edges, or none; each a number of degrees in range, as text from a query or as a
 * number; the south is not above the north, and the west is not east of the east.
 */
function parseArea(raw: {
  south?: unknown;
  west?: unknown;
  north?: unknown;
  east?: unknown;
}): IResult<SearchArea | null> {
  const edges = [raw.south, raw.west, raw.north, raw.east];
  if (edges.every(edge => edge === undefined)) return Result.ok(null);
  if (edges.some(edge => edge === undefined)) return Result.fail(new AreaEdgesPartial(raw));

  const south = parseDegrees(raw.south, LATITUDE_MAX);
  if (south === null) return Result.fail(new InvalidCoordinate('south', raw.south));
  const north = parseDegrees(raw.north, LATITUDE_MAX);
  if (north === null) return Result.fail(new InvalidCoordinate('north', raw.north));
  const west = parseDegrees(raw.west, LONGITUDE_MAX);
  if (west === null) return Result.fail(new InvalidCoordinate('west', raw.west));
  const east = parseDegrees(raw.east, LONGITUDE_MAX);
  if (east === null) return Result.fail(new InvalidCoordinate('east', raw.east));

  if (south > north) return Result.fail(new SouthAboveNorth(south, north));
  if (west > east) return Result.fail(new WestEastOfEast(west, east));
  return Result.ok({ south, west, north, east });
}

/** A number of degrees from minus the limit to the limit, as a number or as text; anything else is `null`. */
function parseDegrees(raw: unknown, limit: number): number | null {
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  return Number.isFinite(value) && Math.abs(value) <= limit ? value : null;
}

/**
 * Not given: no journey. Given: the point (`latitude,longitude`) and the minutes, both; the mode `driving` when none is named. The
 * point is in range, the minutes a whole number from 1 to 240, the mode one of the four.
 */
function parseTravel(raw: {
  travelFrom?: unknown;
  travelMinutes?: unknown;
  travelMode?: unknown;
}): IResult<SearchTravel | null> {
  const none = (value: unknown) => value === undefined || value === null || value === '';
  if (none(raw.travelFrom) && none(raw.travelMinutes) && none(raw.travelMode)) return Result.ok(null);
  if (none(raw.travelFrom) || none(raw.travelMinutes)) return Result.fail(new TravelPartial());
  const parts = typeof raw.travelFrom === 'string' ? raw.travelFrom.split(',') : [];
  const latitude = parts.length === 2 ? parseDegrees(parts[0], LATITUDE_MAX) : null;
  const longitude = parts.length === 2 ? parseDegrees(parts[1], LONGITUDE_MAX) : null;
  if (latitude === null || longitude === null) return Result.fail(new InvalidTravelFrom(raw.travelFrom));
  const minutes = typeof raw.travelMinutes === 'number' ? raw.travelMinutes : Number(raw.travelMinutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > TRAVEL_MINUTES_MAX)
    return Result.fail(new InvalidTravelMinutes(raw.travelMinutes));
  const mode = none(raw.travelMode) ? 'driving' : raw.travelMode;
  if (!TRAVEL_MODES.includes(mode as TravelMode)) return Result.fail(new UnknownTravelMode(raw.travelMode));
  return Result.ok({ from: { latitude, longitude }, minutes, mode: mode as TravelMode });
}

/** The box a journey cannot leave: its point, and as far each way as its mode goes in a straight line in its minutes. */
export function areaOfJourney(travel: SearchTravel): SearchArea {
  const km = (TRAVEL_SPEEDS[travel.mode] * travel.minutes) / 60;
  const dLat = km / 111.195;
  const dLng = km / (111.195 * Math.max(Math.cos((travel.from.latitude * Math.PI) / 180), 0.01));
  return {
    south: Math.max(travel.from.latitude - dLat, -LATITUDE_MAX),
    north: Math.min(travel.from.latitude + dLat, LATITUDE_MAX),
    west: Math.max(travel.from.longitude - dLng, -LONGITUDE_MAX),
    east: Math.min(travel.from.longitude + dLng, LONGITUDE_MAX),
  };
}

function sameArea(a: SearchArea, b: SearchArea): boolean {
  return a.south === b.south && a.west === b.west && a.north === b.north && a.east === b.east;
}

function parseFilters(
  raw: {
    maxPrice?: unknown;
    currency?: unknown;
    amenities?: unknown;
    settings?: unknown;
    pets?: unknown;
    free?: unknown;
    venues?: unknown;
    eventType?: unknown;
    instant?: unknown;
    cancellation?: unknown;
    verified?: unknown;
    minRating?: unknown;
    deals?: unknown;
    writtenIn?: unknown;
  },
  settingNames: readonly string[],
): IResult<SearchFilters> {
  const currency = raw.currency === undefined || raw.currency === null ? null : Currency.create(raw.currency);
  if (currency?.isFailure()) return Result.fail(currency.error);
  const maxPrice = parseMaxPrice(raw.maxPrice);
  if (maxPrice.isFailure()) return Result.fail(maxPrice.error);
  const amenities = parseAmenities(raw.amenities);
  if (amenities.isFailure()) return Result.fail(amenities.error);
  const settings = parseSettings(raw.settings, settingNames);
  if (settings.isFailure()) return Result.fail(settings.error);
  const pets = parsePets(raw.pets);
  if (pets.isFailure()) return Result.fail(pets.error);
  const free = parseFree(raw.free);
  if (free.isFailure()) return Result.fail(free.error);
  const venues = parseVenues(raw.venues);
  if (venues.isFailure()) return Result.fail(venues.error);
  const eventType = parseEventType(raw.eventType);
  if (eventType.isFailure()) return Result.fail(eventType.error);
  const instant = parseFlag(raw.instant, value => new InvalidInstantFilter(value));
  if (instant.isFailure()) return Result.fail(instant.error);
  const cancellation = parseCancellation(raw.cancellation);
  if (cancellation.isFailure()) return Result.fail(cancellation.error);
  const verified = parseFlag(raw.verified, value => new InvalidVerifiedFilter(value));
  if (verified.isFailure()) return Result.fail(verified.error);
  const minRating = parseMinRating(raw.minRating);
  if (minRating.isFailure()) return Result.fail(minRating.error);
  const deals = parseFlag(raw.deals, value => new InvalidDealsFilter(value));
  if (deals.isFailure()) return Result.fail(deals.error);
  const writtenIn = parseWrittenIn(raw.writtenIn);
  if (writtenIn.isFailure()) return Result.fail(writtenIn.error);
  return Result.ok({
    currency: currency ? (currency.data as Currency).code : null,
    maxPrice: maxPrice.data,
    amenities: amenities.data,
    settings: settings.data,
    pets: pets.data,
    free: free.data,
    venues: venues.data,
    eventType: eventType.data,
    instant: instant.data,
    cancellation: cancellation.data,
    verified: verified.data,
    minRating: minRating.data,
    deals: deals.data,
    writtenIn: writtenIn.data,
  });
}

/** Not given, or `false`: no filter. `true`: the filter applies. Anything else is refused with the filter's own rule. */
function parseFlag(raw: unknown, refusal: (value: unknown) => Exception): IResult<boolean> {
  if (raw === undefined || raw === 'false' || raw === false) return Result.ok(false);
  if (raw === 'true' || raw === true) return Result.ok(true);
  return Result.fail(refusal(raw));
}

/** Not given: every policy. Given: `flexible` or `moderate`, the strictest policy kept; `strict` keeps them all and is no filter. */
function parseCancellation(raw: unknown): IResult<CancellationFilter | null> {
  if (raw === undefined) return Result.ok(null);
  if (raw === 'flexible' || raw === 'moderate') return Result.ok(raw);
  return Result.fail(new UnknownCancellationFilter(raw));
}

/** Not given: every language. Given: a language's ISO 639-1 code, two letters, whatever their case. */
function parseWrittenIn(raw: unknown): IResult<string | null> {
  if (raw === undefined) return Result.ok(null);
  if (typeof raw !== 'string' || !/^[a-z]{2}$/i.test(raw.trim())) return Result.fail(new InvalidWrittenIn(raw));
  return Result.ok(raw.trim().toLowerCase());
}

/** Not given: no lowest rating. Given: a number from 1 to 5, as text from a query or as a number. */
function parseMinRating(raw: unknown): IResult<number | null> {
  if (raw === undefined) return Result.ok(null);
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d(\.\d+)?$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isFinite(value) || value < 1 || value > 5) return Result.fail(new InvalidMinRating(raw));
  return Result.ok(value);
}

/** Not given: no highest price. Given: a whole number of cents, 0 or more, as text from a query or as a number. */
function parseMaxPrice(raw: unknown): IResult<number | null> {
  if (raw === undefined) return Result.ok(null);
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(value) || value < 0) return Result.fail(new InvalidMaxPrice(raw));
  return Result.ok(value);
}

/** Not given: no amenity. Given: comma-separated names, each on the list; a name repeated is read once. */
function parseAmenities(raw: unknown): IResult<AmenityName[]> {
  if (raw === undefined) return Result.ok([]);
  if (typeof raw !== 'string') return Result.fail(new UnknownFilterAmenity(raw));

  const names: AmenityName[] = [];
  for (const each of raw.split(',').map(name => name.trim())) {
    if (!(AMENITIES as readonly string[]).includes(each)) return Result.fail(new UnknownFilterAmenity(each));
    if (!names.includes(each as AmenityName)) names.push(each as AmenityName);
  }
  return Result.ok(names);
}

/**
 * Not given: no setting. Given: comma-separated names, each on the list as it stands (ADR 122, ADR 124); a name repeated is read
 * once.
 */
function parseSettings(raw: unknown, settingNames: readonly string[]): IResult<string[]> {
  if (raw === undefined) return Result.ok([]);
  if (typeof raw !== 'string') return Result.fail(new UnknownFilterSetting(raw));

  const names: string[] = [];
  for (const each of raw.split(',').map(name => name.trim())) {
    if (!settingNames.includes(each)) return Result.fail(new UnknownFilterSetting(each));
    if (!names.includes(each)) names.push(each);
  }
  return Result.ok(names);
}

/** Not given, or `false`: no filter. `true`: the listings that allow pets. Anything else is refused. */
function parsePets(raw: unknown): IResult<boolean> {
  if (raw === undefined || raw === 'false') return Result.ok(false);
  if (raw === 'true') return Result.ok(true);
  return Result.fail(new InvalidPets(raw));
}

/** Not given, or `false`: every listing, free or not. `true`: only the listings hosted for free. */
function parseFree(raw: unknown): IResult<boolean> {
  if (raw === undefined || raw === 'false') return Result.ok(false);
  if (raw === 'true') return Result.ok(true);
  return Result.fail(new InvalidFreeFilter(raw));
}

/** Not given, or `false`: homes and venues. `true`: only the event venues (the event-venues storm). */
function parseVenues(raw: unknown): IResult<boolean> {
  if (raw === undefined || raw === 'false') return Result.ok(false);
  if (raw === 'true') return Result.ok(true);
  return Result.fail(new InvalidVenuesFilter(raw));
}

/**
 * Not given: no event. Given: the name of one event, as `GET /event-types` lists them, which keeps only the venues that take it (the
 * event-venues storm). A name that is no event's finds no venue.
 */
function parseEventType(raw: unknown): IResult<string | null> {
  if (raw === undefined) return Result.ok(null);
  if (typeof raw !== 'string' || !/^[a-z]+(-[a-z]+)*$/.test(raw)) return Result.fail(new InvalidEventTypeFilter(raw));
  return Result.ok(raw);
}

/**
 * Not given, or `default`: the order the port gives. `rating`: the highest rating first; `price`: the lowest price first;
 * `distance`: the nearest first. Any other value is refused.
 */
function parseSort(raw: unknown): IResult<SearchSort> {
  if (raw === undefined || raw === 'default') return Result.ok('default');
  if (raw === 'rating' || raw === 'price' || raw === 'distance') return Result.ok(raw);
  return Result.fail(new UnknownSort(raw));
}

/** The centre of an area, in degrees: the point a search sorted by distance measures from. */
export function centreOf(area: SearchArea): { latitude: number; longitude: number } {
  return { latitude: (area.south + area.north) / 2, longitude: (area.west + area.east) / 2 };
}

/** Not given: the example listings are left out. `only`: they are the only ones found. Any other value is refused. */
function parseExamples(raw: unknown): IResult<SearchExamples> {
  if (raw === undefined) return Result.ok('none');
  if (raw === 'only') return Result.ok('only');
  return Result.fail(new UnknownExampleFilter(raw));
}

function parseStay(checkIn: unknown, checkOut: unknown): IResult<Stay | null> {
  if (checkIn === undefined && checkOut === undefined) return Result.ok(null);
  if (checkIn === undefined || checkOut === undefined) return Result.fail(new DatesNotPaired(checkIn, checkOut));

  const from = parseDay(checkIn);
  if (!from) return Result.fail(new InvalidDate(checkIn));
  const to = parseDay(checkOut);
  if (!to) return Result.fail(new InvalidDate(checkOut));

  const nights = (to.getTime() - from.getTime()) / DAY_MS;
  if (nights < 1) return Result.fail(new NoNight(checkIn, checkOut));
  return Result.ok({ checkIn: from, checkOut: to, nights });
}
