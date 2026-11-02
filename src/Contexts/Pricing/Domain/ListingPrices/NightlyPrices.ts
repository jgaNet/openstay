import { IResult, Result } from '@Architecture/Domain';

import {
  NightlyPriceDateInvalid,
  NightlyPriceInPast,
  NightlyPriceRepeated,
  NightlyPricesCountInvalid,
  NightlyPriceTooLow,
} from '@Contexts/Pricing/Domain/ListingPrices/NightlyPriceExceptions';

/** The most nights one request may price. */
export const MAX_NIGHTLY_PRICES = 366;

/** The least a nightly price may be, in cents. */
export const MIN_NIGHTLY_PRICE = 100;

/** One night and the price it is charged, in cents, as the host sent it. */
export interface NightlyPriceFields {
  date: string;
  nightlyPrice: number;
}

/**
 * The nights of one request, checked as a whole: from 1 to 366 nights, each a real day (YYYY-MM-DD) that is not before
 * `today`, each named once, each at a whole number of cents from 100. Any one that fails refuses them all. The result is
 * in date order.
 */
export function nightlyPricesOf(prices: readonly NightlyPriceFields[], today: string): IResult<NightlyPriceFields[]> {
  if (prices.length === 0 || prices.length > MAX_NIGHTLY_PRICES) {
    return Result.fail(new NightlyPricesCountInvalid({ count: prices.length }));
  }

  const named = new Set<string>();
  const checked: NightlyPriceFields[] = [];
  for (const { date, nightlyPrice } of prices) {
    if (!isRealDay(date)) return Result.fail(new NightlyPriceDateInvalid({ date }));
    if (date < today) return Result.fail(new NightlyPriceInPast({ date }));
    if (named.has(date)) return Result.fail(new NightlyPriceRepeated({ date }));
    if (!Number.isInteger(nightlyPrice) || nightlyPrice < MIN_NIGHTLY_PRICE) {
      return Result.fail(new NightlyPriceTooLow({ date, nightlyPrice }));
    }
    named.add(date);
    checked.push({ date, nightlyPrice });
  }

  return Result.ok(checked.sort((a, b) => a.date.localeCompare(b.date)));
}

/** The day of a moment, as YYYY-MM-DD in UTC. Time is a parameter: callers pass the moment they decide at. */
export function dayOf(moment: Date = new Date()): string {
  return moment.toISOString().slice(0, 10);
}

function isRealDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === day;
}
