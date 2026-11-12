import { dayOf } from '../dates';
import { Refusal } from '../errors';
import { AMENITIES, Amenity } from './amenities';
import { currencyOfQuery, Currency } from './currencies';
import { inDegrees, LATITUDE, LONGITUDE } from './location';

/**
 * A box of the map: a southern and a northern latitude and a western and an eastern longitude, in degrees. Its edges
 * are part of it, and a listing is found inside it when its location is.
 */
export interface Area {
  south: number;
  west: number;
  north: number;
  east: number;
}

/**
 * What a traveller searches for. A search names a city, or an area, or both. `checkIn` and `checkOut` are both given
 * or both absent; the stay is the nights from `checkIn` up to, not including, `checkOut`. Dates are `YYYY-MM-DD`.
 * The filters only remove listings: `maxPrice` is the highest nightly price in the currency's minor unit, in `currency` (euros when
 * none is given) and keeps only the listings in that currency; `currency` keeps only the listings priced in it (request 87);
 * `amenities` are the amenities every listing found must have, and `pets` keeps only the listings that allow pets.
 */
export interface Search {
  city?: string;
  area?: Area;
  guests: number;
  checkIn?: string;
  checkOut?: string;
  currency?: Currency;
  maxPrice?: number;
  amenities: Amenity[];
  pets: boolean;
  sort: Sort;
}

/**
 * The order a search answers in: `rating` puts the best-reviewed listings first; `default` is the order a search has always
 * given. The sort only changes the order, never which listings are found.
 */
export type Sort = 'rating' | 'default';

/** The query string of a search, as it arrives: every field is text, and may be missing. */
export interface SearchQuery {
  city?: unknown;
  south?: unknown;
  west?: unknown;
  north?: unknown;
  east?: unknown;
  checkIn?: unknown;
  checkOut?: unknown;
  guests?: unknown;
  currency?: unknown;
  maxPrice?: unknown;
  amenities?: unknown;
  pets?: unknown;
  sort?: unknown;
  /** The currency the listings' indicative prices are shown in (request 88); read by the route, which never filters by it. */
  display?: unknown;
}

const WHOLE = /^\d+$/;
/** A number of degrees as text: an optional minus sign, then digits with an optional point. */
const DEGREES = /^-?(\d+(\.\d*)?|\.\d+)$/;

/** The amenities a search names, separated by commas: each is one of `AMENITIES`, and the set is in the order of `AMENITIES`. */
function amenitiesOf(text: string): Amenity[] {
  const named = text.split(',').map(amenity => amenity.trim());
  const wanted = new Set<string>();
  for (const amenity of named) {
    if (amenity.length === 0) {
      throw new Refusal(400, 'an amenity is named between the commas');
    }
    if (!AMENITIES.some(known => known === amenity)) {
      throw new Refusal(400, `the amenities are from ${AMENITIES.join(', ')}, not ${amenity}`);
    }
    wanted.add(amenity);
  }
  return AMENITIES.filter(amenity => wanted.has(amenity));
}

/** The sort a search asks for: `rating` or `default`, and `default` when it is not given; any other value is refused with a 400. */
function sortOf(text: string | undefined): Sort {
  if (text === undefined || text === 'default') {
    return 'default';
  }
  if (text === 'rating') {
    return 'rating';
  }
  throw new Refusal(400, `the sort is rating or default, not ${text}`);
}

/** A query field given once as text, or `undefined` when it is not given. */
function given(value: unknown, name: string): string | undefined {
  if (value === undefined || typeof value === 'string') {
    return value;
  }
  throw new Refusal(400, `${name} is given once`);
}

/** A number of degrees given as text, which must be in range for its axis; a refusal is a 400. */
function degreesOf(text: string, name: string, limit: number): number {
  const value = DEGREES.test(text) ? Number(text) : NaN;
  if (!inDegrees(value, limit)) {
    throw new Refusal(400, `${name} is a number of degrees, from -${limit} to ${limit}`);
  }
  return value;
}

/** The box a search gives, or `undefined` when it gives none. It gives all four edges or none. */
function areaOf(query: SearchQuery): Area | undefined {
  const south = given(query.south, 'the south');
  const west = given(query.west, 'the west');
  const north = given(query.north, 'the north');
  const east = given(query.east, 'the east');
  const edges = [south, west, north, east];
  if (edges.every(edge => edge === undefined)) {
    return undefined;
  }
  if (south === undefined || west === undefined || north === undefined || east === undefined) {
    throw new Refusal(400, 'an area needs all of south, west, north and east');
  }
  const area = {
    south: degreesOf(south, 'the south', LATITUDE.limit),
    west: degreesOf(west, 'the west', LONGITUDE.limit),
    north: degreesOf(north, 'the north', LATITUDE.limit),
    east: degreesOf(east, 'the east', LONGITUDE.limit),
  };
  if (area.south > area.north) {
    throw new Refusal(400, 'the south is not above the north');
  }
  if (area.west > area.east) {
    throw new Refusal(400, 'the west is not east of the east');
  }
  return area;
}

/** Checks a search. A search that makes no sense is refused with a 400. */
export function parseSearch(query: SearchQuery): Search {
  const cityText = given(query.city, 'the city');
  const city = cityText?.trim();
  if (city === '') {
    throw new Refusal(400, 'the city is needed when it is given');
  }
  const area = areaOf(query);
  if (city === undefined && area === undefined) {
    throw new Refusal(400, 'a search names a city, an area, or both');
  }
  const place = { city, area };

  const checkIn = given(query.checkIn, 'the check-in');
  const checkOut = given(query.checkOut, 'the check-out');
  if ((checkIn === undefined) !== (checkOut === undefined)) {
    throw new Refusal(400, 'a stay needs both a check-in and a check-out');
  }

  const guestsText = given(query.guests, 'the guests');
  const guests = guestsText === undefined ? 1 : WHOLE.test(guestsText) ? Number(guestsText) : NaN;
  if (!Number.isSafeInteger(guests) || guests < 1) {
    throw new Refusal(400, 'the guests are at least 1');
  }

  // The filters: a currency, a highest price in its minor unit, 0 or more; the amenities named; and whether pets must be allowed.
  const currency = currencyOfQuery(given(query.currency, 'the currency'));
  const priceText = given(query.maxPrice, 'the highest price');
  const maxPrice = priceText === undefined ? undefined : WHOLE.test(priceText) ? Number(priceText) : NaN;
  if (maxPrice !== undefined && !Number.isSafeInteger(maxPrice)) {
    throw new Refusal(400, 'the highest price is in whole units of the currency, 0 or more');
  }
  const amenitiesText = given(query.amenities, 'the amenities');
  const amenities = amenitiesText === undefined ? [] : amenitiesOf(amenitiesText);
  const petsText = given(query.pets, 'the pets');
  if (petsText !== undefined && petsText !== 'true' && petsText !== 'false') {
    throw new Refusal(400, 'pets is true or false');
  }
  const filters = { currency, maxPrice, amenities, pets: petsText === 'true' };
  const sort = sortOf(given(query.sort, 'the sort'));

  if (checkIn === undefined || checkOut === undefined) {
    return { ...place, guests, sort, ...filters };
  }
  const arrival = dayOf(checkIn);
  const departure = dayOf(checkOut);
  if (arrival === undefined || departure === undefined) {
    throw new Refusal(400, 'the dates are YYYY-MM-DD, real days');
  }
  if (departure <= arrival) {
    throw new Refusal(400, 'the check-out is after the check-in, so the stay has at least one night');
  }
  return { ...place, guests, checkIn, checkOut, sort, ...filters };
}
