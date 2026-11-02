import { IResult, Result } from '@Architecture/Domain';

import { LastMinuteDiscountInvalid } from '@Contexts/Pricing/Domain/ListingPrices/LastMinuteDiscountExceptions';

/** A last-minute discount: the stays that start at most `withinDays` days from today take `percent` off their nights. */
export interface LastMinuteDiscountFields {
  withinDays: number;
  percent: number;
}

/** The fewest days a last-minute discount may reach, and the most (docs/adr/0044-the-last-minute-discount.md). */
export const MIN_WITHIN_DAYS = 1;
export const MAX_WITHIN_DAYS = 30;
/** The most a last-minute discount takes off the nights, in whole percent. */
export const MAX_LAST_MINUTE_PERCENT = 50;

/**
 * Checks a last-minute discount: `withinDays` a whole number of days from 1 to 30, `percent` a whole number from 0 to 50.
 * Zero is a discount that takes nothing off, so it is allowed; it has no line on a quote.
 */
export function lastMinuteDiscountOf({
  withinDays,
  percent,
}: LastMinuteDiscountFields): IResult<LastMinuteDiscountFields> {
  const daysValid = Number.isInteger(withinDays) && withinDays >= MIN_WITHIN_DAYS && withinDays <= MAX_WITHIN_DAYS;
  const percentValid = Number.isInteger(percent) && percent >= 0 && percent <= MAX_LAST_MINUTE_PERCENT;
  if (!daysValid || !percentValid) return Result.fail(new LastMinuteDiscountInvalid({ withinDays, percent }));
  return Result.ok({ withinDays, percent });
}
