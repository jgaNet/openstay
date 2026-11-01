import { DAY_MS, parseDate } from './dates';
import type { Problem } from './listing-description';

/** A stay asked for: the check-in and check-out dates, and the nights between them. */
export interface StaySearch {
  readonly checkIn: string;
  readonly checkOut: string;
  readonly nights: number;
}

/** What a search asks for: a city, a number of guests, and a stay when the search gives one. */
export interface ListingSearch {
  readonly city: string;
  readonly guests: number;
  readonly stay?: StaySearch;
}

/** A query parameter given at most once: a string, or not given at all. */
function isGiven(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

/**
 * Reads a search from the query string. A search that makes no sense is a 400: no city, a stay with only one of its
 * dates, a check-out that is not after the check-in, a malformed date, or fewer than one guest. A stay is then used to
 * leave out the listings whose nights are blocked or whose stay limits the stay breaks.
 */
export function describeSearch(query: Record<string, unknown>): ListingSearch | Problem {
  const bad = (error: string): Problem => ({ status: 400, error });
  const { city, checkIn, checkOut, guests } = query;

  if (!isGiven(city) || !isGiven(checkIn) || !isGiven(checkOut) || !isGiven(guests)) {
    return bad('city, checkIn, checkOut and guests may each be given once');
  }
  if (typeof city !== 'string' || city.trim() === '') {
    return bad('a search needs a city');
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
  return stay === undefined ? { city: city.trim(), guests: count } : { city: city.trim(), guests: count, stay };
}
