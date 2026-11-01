import { Amenity, isAmenity } from './amenities';
import { Area, describeArea } from './area';
import { DAY_MS, parseDate } from './dates';
import { isProblem, Problem } from './listing-description';

/** A stay asked for: the check-in and check-out dates, and the nights between them. */
export interface StaySearch {
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
}

/**
 * What a search asks for: a city or an area on the map (or both), a number of guests, and a stay when the search gives
 * one. The filters only leave listings out: `maxPrice` is the highest nightly price in cents, `amenities` are the ones
 * every listing must have, and `pets` keeps only the listings that allow pets.
 */
export interface ListingSearch {
  /** The city, trimmed. Absent when the search is by area alone. */
  readonly city?: string;
  /** The box on the map a listing must be placed in. Absent when the search is by city alone. */
  readonly area?: Area;
  readonly guests: number;
  readonly stay?: StaySearch;
  readonly maxPrice?: number;
  readonly amenities: readonly Amenity[];
  readonly pets: boolean;
}

/** A query parameter given at most once: a string, or not given at all. */
function isGiven(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

/**
 * Reads a search from the query string. A search that makes no sense is a 400: neither a city nor an area, a stay with
 * only one of its dates, a check-out that is not after the check-in, a malformed date, fewer than one guest, a highest
 * price that is not a whole number of cents from 0 up, an amenity that is not one of `AMENITIES` (or an empty one in
 * the list), `pets` other than `true` or `false`, or an area that is malformed (see `describeArea`). A stay is then
 * used to leave out the listings whose nights are blocked or whose stay limits the stay breaks.
 */
export function describeSearch(query: Record<string, unknown>): ListingSearch | Problem {
  const bad = (error: string): Problem => ({ status: 400, error });
  const { city, checkIn, checkOut, guests, maxPrice, amenities, pets } = query;

  if (
    !isGiven(city) ||
    !isGiven(checkIn) ||
    !isGiven(checkOut) ||
    !isGiven(guests) ||
    !isGiven(maxPrice) ||
    !isGiven(amenities) ||
    !isGiven(pets)
  ) {
    return bad('city, checkIn, checkOut, guests, maxPrice, amenities and pets may each be given once');
  }
  const area = describeArea(query);
  if (isProblem(area)) {
    return area;
  }
  if (city === undefined && area === undefined) {
    return bad('a search needs a city, an area, or both');
  }
  if (city !== undefined && city.trim() === '') {
    return bad('a search needs a city, an area, or both');
  }
  if ((checkIn === undefined) !== (checkOut === undefined)) {
    return bad('a stay needs both a checkIn and a checkOut, or neither');
  }
  let stay: StaySearch | undefined;
  if (checkIn !== undefined && checkOut !== undefined) {
    const arrival = parseDate(checkIn);
    const departure = parseDate(checkOut);
    if (arrival === undefined || departure === undefined) {
      return bad('checkIn and checkOut must be dates written YYYY-MM-DD');
    }
    if (departure < arrival + DAY_MS) {
      return bad('the checkOut must be at least one night after the checkIn');
    }
    stay = { checkIn, checkOut, nights: (departure - arrival) / DAY_MS };
  }

  let count = 1;
  if (guests !== undefined) {
    if (!/^\d+$/.test(guests)) {
      return bad('guests must be a whole number');
    }
    count = Number(guests);
    if (count < 1) {
      return bad('guests must be at least 1');
    }
  }
  let maxNightlyPrice: number | undefined;
  if (maxPrice !== undefined) {
    if (!/^\d+$/.test(maxPrice)) {
      return bad('maxPrice must be a whole number of cents, 0 or more');
    }
    maxNightlyPrice = Number(maxPrice);
  }

  let wanted: Amenity[] = [];
  if (amenities !== undefined) {
    const names = amenities.split(',').map(name => name.trim());
    if (names.some(name => name === '')) {
      return bad('amenities must be a comma-separated list of names, none of them empty');
    }
    if (!names.every(isAmenity)) {
      return bad('amenities must be names from the list of amenities a listing may offer');
    }
    wanted = (names as Amenity[]).filter((name, index) => names.indexOf(name) === index);
  }

  let allowsPets = false;
  if (pets !== undefined) {
    if (pets !== 'true' && pets !== 'false') {
      return bad('pets must be true or false');
    }
    allowsPets = pets === 'true';
  }

  return {
    ...(city === undefined ? {} : { city: city.trim() }),
    ...(area === undefined ? {} : { area }),
    guests: count,
    ...(stay === undefined ? {} : { stay }),
    ...(maxNightlyPrice === undefined ? {} : { maxPrice: maxNightlyPrice }),
    amenities: wanted,
    pets: allowsPets,
  };
}
