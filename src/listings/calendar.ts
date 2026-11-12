import { dateText, DAY_MS, dayOf } from '../dates';
import { Refusal } from '../errors';

/** The most nights a range of nights may have, and the longest stay a listing may take. */
export const MAX_NIGHTS = 365;

/** A range of nights: `from` is the first night, `to` the day after the last one. Dates are `YYYY-MM-DD`. */
export interface NightRange {
  from: string;
  to: string;
}

/** A night of a calendar, whether it can be booked, and `import` when an imported event blocks it (request 96). */
export interface CalendarDay {
  date: string;
  available: boolean;
  source: 'import' | null;
}

/** The shortest and the longest stay a listing takes, in nights. */
export interface StayLimits {
  minNights: number;
  maxNights: number;
}

/**
 * Checks a range of nights: both dates are real, the range has at least one night and at most `MAX_NIGHTS`.
 * A range that fails is refused with `status`, which is a 422 for a body and a 400 for a query string.
 */
export function checkRange({ from, to }: NightRange, status: 400 | 422): NightRange {
  const start = dayOf(from);
  const end = dayOf(to);
  if (start === undefined || end === undefined) {
    throw new Refusal(status, 'the dates are YYYY-MM-DD, real days');
  }
  if (end <= start) {
    throw new Refusal(status, 'the range ends after it starts, so it has at least one night');
  }
  if ((end - start) / DAY_MS > MAX_NIGHTS) {
    throw new Refusal(status, `a range has at most ${MAX_NIGHTS} nights`);
  }
  return { from, to };
}

/** The nights of a checked range, each as `YYYY-MM-DD`, in date order. */
export function nightsOf({ from, to }: NightRange): string[] {
  const nights: string[] = [];
  for (let day = dayOf(from) ?? NaN; day < (dayOf(to) ?? NaN); day += DAY_MS) {
    nights.push(dateText(day));
  }
  return nights;
}

/** Checks the stay limits: each is a whole number of nights from 1 to `MAX_NIGHTS`, and the shortest is not above the longest. */
export function checkStayLimits({ minNights, maxNights }: StayLimits): StayLimits {
  if (!Number.isSafeInteger(minNights) || minNights < 1 || minNights > MAX_NIGHTS) {
    throw new Refusal(422, `the shortest stay is from 1 to ${MAX_NIGHTS} nights`);
  }
  if (!Number.isSafeInteger(maxNights) || maxNights < 1 || maxNights > MAX_NIGHTS) {
    throw new Refusal(422, `the longest stay is from 1 to ${MAX_NIGHTS} nights`);
  }
  if (minNights > maxNights) {
    throw new Refusal(422, 'the shortest stay is not above the longest');
  }
  return { minNights, maxNights };
}
