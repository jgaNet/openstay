import { requireNumber, requireObject } from '../fields';
import { HttpError } from '../http';

/** A stay of this many nights or more gets the weekly discount. */
export const WEEKLY_NIGHTS = 7;
/** A stay of this many nights or more gets the monthly discount instead of the weekly one. */
export const MONTHLY_NIGHTS = 28;
/** The highest discount a host may give, as a whole percentage. */
export const MAX_DISCOUNT_PERCENT = 50;

/** The discounts a listing gives for longer stays, each a whole percentage from 0 to 50. Both are 0 until set. */
export interface Discounts {
  weeklyPercent: number;
  monthlyPercent: number;
}

/** The discounts of a listing no host has set them for. */
export const UNDECLARED_DISCOUNTS: Discounts = { weeklyPercent: 0, monthlyPercent: 0 };

/**
 * The discounts a host sets: `weeklyPercent` and `monthlyPercent` in the body, each a whole percentage from 0 to
 * `MAX_DISCOUNT_PERCENT`. A missing or mistyped field is `400`; a percentage not allowed is `422`.
 */
export function parseDiscounts(body: unknown): Discounts {
  const fields = requireObject(body);
  const weeklyPercent = requireNumber(fields, 'weeklyPercent');
  const monthlyPercent = requireNumber(fields, 'monthlyPercent');
  for (const [field, percent] of [
    ['weeklyPercent', weeklyPercent],
    ['monthlyPercent', monthlyPercent],
  ] as const) {
    if (!Number.isInteger(percent) || percent < 0 || percent > MAX_DISCOUNT_PERCENT) {
      throw new HttpError(422, `${field} must be a whole percentage from 0 to ${MAX_DISCOUNT_PERCENT}`);
    }
  }
  return { weeklyPercent, monthlyPercent };
}

/**
 * The discount a stay gets, as a quote's line: its name and its amount in cents, negative. A stay of `MONTHLY_NIGHTS`
 * or more gets the monthly discount, one of `WEEKLY_NIGHTS` or more the weekly one, and a shorter stay none. The
 * discount is a share of the nights' amount alone, rounded down to the cent before it is made negative. A stay that
 * gets no discount, or a discount of 0, gives `undefined`.
 */
export function discountOf(
  discounts: Discounts,
  nights: number,
  nightsAmount: number,
): { label: string; amount: number } | undefined {
  let label: string;
  let percent: number;
  if (nights >= MONTHLY_NIGHTS) {
    label = 'Monthly discount';
    percent = discounts.monthlyPercent;
  } else if (nights >= WEEKLY_NIGHTS) {
    label = 'Weekly discount';
    percent = discounts.weeklyPercent;
  } else {
    return undefined;
  }
  if (percent === 0) {
    return undefined;
  }
  return { label, amount: -Math.floor((nightsAmount * percent) / 100) };
}
