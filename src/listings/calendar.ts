import { DAY_MS, nightsBetween, parseDate } from './dates';
import { isRecord, Problem } from './listing-description';

/** The most nights one range, one stay limit or one calendar answer may cover. */
export const MAX_NIGHTS = 365;

/** A range of nights: from the date `from`, up to the night before `to`. `nights` lists them in date order. */
export interface NightRange {
  readonly from: string;
  readonly to: string;
  readonly nights: readonly string[];
}

/** The shortest and the longest stay a listing takes, in nights. */
export interface StayLimits {
  readonly minNights: number;
  readonly maxNights: number;
}

/** One night of a calendar: its date, and whether it can be booked. */
export interface CalendarDay {
  readonly date: string;
  readonly available: boolean;
}

/**
 * Reads a range of nights from two values that should be dates written `YYYY-MM-DD`. Missing or non-string values are a
 * 400; a date that is not real, a range with no night, or one longer than `MAX_NIGHTS` nights is a 422.
 */
export function describeNights(from: unknown, to: unknown): NightRange | Problem {
  if (typeof from !== 'string' || typeof to !== 'string') {
    return { status: 400, error: 'from and to must be dates written YYYY-MM-DD' };
  }
  const start = parseDate(from);
  const end = parseDate(to);
  if (start === undefined || end === undefined) {
    return { status: 422, error: 'from and to must be real dates written YYYY-MM-DD' };
  }
  if (end <= start) {
    return { status: 422, error: 'the range must have at least one night: to must be after from' };
  }
  if ((end - start) / DAY_MS > MAX_NIGHTS) {
    return { status: 422, error: `the range must have at most ${MAX_NIGHTS} nights` };
  }
  return { from, to, nights: nightsBetween(from, to) };
}

/**
 * Reads the stay limits from a request body. Both are required, since the request replaces them. A value of the wrong
 * JSON type is a 400; a limit that is not a whole number from 1 to `MAX_NIGHTS`, or a shortest above the longest, is a
 * 422.
 */
export function describeStayLimits(body: unknown): StayLimits | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { minNights, maxNights } = body;
  if (typeof minNights !== 'number' || typeof maxNights !== 'number') {
    return { status: 400, error: 'minNights and maxNights must be numbers' };
  }
  const isNightCount = (value: number) => Number.isInteger(value) && value >= 1 && value <= MAX_NIGHTS;
  if (!isNightCount(minNights) || !isNightCount(maxNights)) {
    return { status: 422, error: `minNights and maxNights must be whole numbers from 1 to ${MAX_NIGHTS}` };
  }
  if (minNights > maxNights) {
    return { status: 422, error: 'minNights must not be above maxNights' };
  }
  return { minNights, maxNights };
}

/** The calendar of a listing over `range`: one day per night in date order, blocked nights unavailable. */
export function calendarOf(range: NightRange, blockedNights: ReadonlySet<string>): CalendarDay[] {
  return range.nights.map(date => ({ date, available: !blockedNights.has(date) }));
}
