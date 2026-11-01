import { isRecord, Problem } from './listing-description';

/** The longest discount a host may set, in whole percent of the nights. */
export const MAX_DISCOUNT_PERCENT = 50;

/** A stay of at least this many nights gets the weekly discount. */
export const WEEKLY_STAY_NIGHTS = 7;

/** A stay of at least this many nights gets the monthly discount instead of the weekly one. */
export const MONTHLY_STAY_NIGHTS = 28;

/** The long-stay discounts of a listing, each a whole percentage from 0 to `MAX_DISCOUNT_PERCENT`. 0 until declared. */
export interface Discounts {
  readonly weeklyPercent: number;
  readonly monthlyPercent: number;
}

export const NO_DISCOUNTS: Discounts = { weeklyPercent: 0, monthlyPercent: 0 };

/**
 * Reads the discounts from a request body: both percentages, which the request replaces together. A value of the wrong
 * JSON type is a 400; a percentage that is not a whole number from 0 to `MAX_DISCOUNT_PERCENT` is a 422.
 */
export function describeDiscounts(body: unknown): Discounts | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { weeklyPercent, monthlyPercent } = body;
  if (typeof weeklyPercent !== 'number' || typeof monthlyPercent !== 'number') {
    return { status: 400, error: 'weeklyPercent and monthlyPercent must be numbers' };
  }
  const valid = (percent: number) => Number.isInteger(percent) && percent >= 0 && percent <= MAX_DISCOUNT_PERCENT;
  if (!valid(weeklyPercent) || !valid(monthlyPercent)) {
    return {
      status: 422,
      error: `the discounts must be whole percentages from 0 to ${MAX_DISCOUNT_PERCENT}`,
    };
  }
  return { weeklyPercent, monthlyPercent };
}
