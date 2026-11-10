import { clockNow } from '../clock';
import { DAY_MS, dayOf } from '../dates';
import { Refusal } from '../errors';

/** The most nights one bulk price change may set. */
export const MAX_NIGHT_PRICES = 366;
const MIN_NIGHTLY_PRICE = 100;

/** The nightly price of one night, as a host sends it: the night is `YYYY-MM-DD` and the price is in cents. */
export interface NightPriceInput {
  date: string;
  nightlyPrice: number;
}

/**
 * Checks a bulk price change: from 1 to `MAX_NIGHT_PRICES` nights, each a real date that is not before today (UTC), at
 * least `MIN_NIGHTLY_PRICE` cents, and each night given once. A change that fails is refused (422) before anything is
 * changed. Answers the nights in the order given.
 */
export function checkNightPrices(prices: NightPriceInput[], now: number = clockNow()): NightPriceInput[] {
  if (prices.length === 0 || prices.length > MAX_NIGHT_PRICES) {
    throw new Refusal(422, `a change sets from 1 to ${MAX_NIGHT_PRICES} nights`);
  }
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  const seen = new Set<string>();
  const checked: NightPriceInput[] = [];
  for (const { date, nightlyPrice } of prices) {
    const day = dayOf(date);
    if (day === undefined) {
      throw new Refusal(422, 'the dates are YYYY-MM-DD, real days');
    }
    if (day < today) {
      throw new Refusal(422, `the night ${date} is before today`);
    }
    if (!Number.isSafeInteger(nightlyPrice) || nightlyPrice < MIN_NIGHTLY_PRICE) {
      throw new Refusal(422, `the nightly price is at least ${MIN_NIGHTLY_PRICE} cents`);
    }
    if (seen.has(date)) {
      throw new Refusal(422, `the night ${date} is given once`);
    }
    seen.add(date);
    checked.push({ date, nightlyPrice });
  }
  return checked;
}
