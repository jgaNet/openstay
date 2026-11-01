import type { Problem } from './listing-description';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** What a search asks for: a city and a number of guests. */
export interface ListingSearch {
  readonly city: string;
  readonly guests: number;
}

/** A query parameter given at most once: a string, or not given at all. */
function isGiven(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

/** A calendar date written `YYYY-MM-DD`, as the milliseconds at its start in UTC; undefined when it is not one. */
function parseDate(value: string): number | undefined {
  if (!DATE_PATTERN.test(value)) {
    return undefined;
  }
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value ? undefined : time;
}

/**
 * Reads a search from the query string. A search that makes no sense is a 400: no city, a stay with only one of its
 * dates, a check-out that is not after the check-in, a malformed date, or fewer than one guest. The stay is checked
 * but not yet used for anything, because no blocked nights or bookings exist to be checked against.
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
  if (checkIn !== undefined && checkOut !== undefined) {
    const arrival = parseDate(checkIn);
    const departure = parseDate(checkOut);
    if (arrival === undefined || departure === undefined) {
      return bad('checkIn and checkOut must be dates written YYYY-MM-DD');
    }
    if (departure < arrival + DAY_MS) {
      return bad('the checkOut must be at least one night after the checkIn');
    }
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
  return { city: city.trim(), guests: count };
}
