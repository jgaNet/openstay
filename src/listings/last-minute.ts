import { isRecord, Problem } from './listing-description';
import { MAX_DISCOUNT_PERCENT } from './discounts';

/** The most days ahead a last-minute discount may reach: a stay starting within this many days of today gets it. */
export const MAX_LAST_MINUTE_WITHIN_DAYS = 30;

/**
 * The last-minute discount of a listing: a percentage of the nights (`percent`, from 0 to `MAX_DISCOUNT_PERCENT`) for a
 * stay whose check-in is at most `withinDays` days from today. A listing has none until its host sets one.
 */
export interface LastMinute {
  readonly withinDays: number;
  readonly percent: number;
}

/**
 * Reads the last-minute discount from a request body: both values at once. A value of the wrong JSON type is a 400; a
 * number of days that is not a whole number from 1 to `MAX_LAST_MINUTE_WITHIN_DAYS`, or a percentage that is not a whole
 * number from 0 to `MAX_DISCOUNT_PERCENT`, is a 422.
 */
export function describeLastMinute(body: unknown): LastMinute | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { withinDays, percent } = body;
  if (typeof withinDays !== 'number' || typeof percent !== 'number') {
    return { status: 400, error: 'withinDays and percent must be numbers' };
  }
  if (!Number.isInteger(withinDays) || withinDays < 1 || withinDays > MAX_LAST_MINUTE_WITHIN_DAYS) {
    return {
      status: 422,
      error: `withinDays must be a whole number of days from 1 to ${MAX_LAST_MINUTE_WITHIN_DAYS}`,
    };
  }
  if (!Number.isInteger(percent) || percent < 0 || percent > MAX_DISCOUNT_PERCENT) {
    return {
      status: 422,
      error: `percent must be a whole percentage from 0 to ${MAX_DISCOUNT_PERCENT}`,
    };
  }
  return { withinDays, percent };
}

/**
 * Whether a stay checking in `daysNotice` days from today gets the last-minute discount of `lastMinute`: a check-in today
 * or later, and at most `withinDays` days ahead.
 */
export function appliesLastMinute(lastMinute: LastMinute, daysNotice: number): boolean {
  return daysNotice >= 0 && daysNotice <= lastMinute.withinDays;
}
