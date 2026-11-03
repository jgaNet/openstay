import { requireNumber, requireObject } from '../fields';
import { HttpError } from '../http';

/** A stay of this many nights or more gets the weekly discount. */
export const WEEKLY_NIGHTS = 7;
/** A stay of this many nights or more gets the monthly discount instead of the weekly one. */
export const MONTHLY_NIGHTS = 28;
/** The highest discount a host may give, as a whole percentage. */
export const MAX_DISCOUNT_PERCENT = 50;
/** The most days ahead a last-minute discount may reach, so a stay checking in at most this many days from today. */
export const MAX_LAST_MINUTE_DAYS = 30;

/** The discounts a listing gives for longer stays, each a whole percentage from 0 to 50. Both are 0 until set. */
export interface Discounts {
  weeklyPercent: number;
  monthlyPercent: number;
}

/** The discounts of a listing no host has set them for. */
export const UNDECLARED_DISCOUNTS: Discounts = { weeklyPercent: 0, monthlyPercent: 0 };

/**
 * The last-minute discount of a listing: a stay that checks in at most `withinDays` days from today gets `percent`
 * off its nights. `withinDays` is 1 to `MAX_LAST_MINUTE_DAYS`, and `percent` a whole percentage from 0 to 50.
 */
export interface LastMinute {
  withinDays: number;
  percent: number;
}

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
 * The last-minute discount a host sets: `withinDays` and `percent` in the body. `withinDays` is a whole number of days
 * from 1 to `MAX_LAST_MINUTE_DAYS`, `percent` a whole percentage from 0 to `MAX_DISCOUNT_PERCENT`. A missing or
 * mistyped field is `400`; a value not allowed is `422`.
 */
export function parseLastMinute(body: unknown): LastMinute {
  const fields = requireObject(body);
  const withinDays = requireNumber(fields, 'withinDays');
  const percent = requireNumber(fields, 'percent');
  if (!Number.isInteger(withinDays) || withinDays < 1 || withinDays > MAX_LAST_MINUTE_DAYS) {
    throw new HttpError(422, `withinDays must be a whole number of days from 1 to ${MAX_LAST_MINUTE_DAYS}`);
  }
  if (!Number.isInteger(percent) || percent < 0 || percent > MAX_DISCOUNT_PERCENT) {
    throw new HttpError(422, `percent must be a whole percentage from 0 to ${MAX_DISCOUNT_PERCENT}`);
  }
  return { withinDays, percent };
}

/** The stay a discount is worked out for: its nights, how many days ahead it checks in, and its nights' amount in cents. */
export interface DiscountedStay {
  nights: number;
  daysAhead: number;
  nightsAmount: number;
}

/**
 * The discount a stay gets, as a quote's line: its name, its amount in cents, negative, and whether it is a promotion
 * code's (`fromPromotion`). A stay can have several discounts: the length one (the monthly discount from `MONTHLY_NIGHTS`
 * nights, else the weekly one from `WEEKLY_NIGHTS`), the last-minute one, when the stay checks in at most `withinDays`
 * days ahead, and the promotion code's, when the stay is given one (`promotion`, its percentage). Only the largest of
 * them is given. Each is a share of the nights' amount alone, rounded down to the cent before it is made negative.
 * A stay that gets no discount, or only discounts of 0, gives `undefined`. On a tie the earlier of them is given: the
 * length discount, then the last-minute one, then the promotion code's, so a code gives way to an equal discount.
 */
export function discountOf(
  discounts: Discounts,
  lastMinute: LastMinute | null,
  stay: DiscountedStay,
  promotion?: { code: string; percent: number },
): { label: string; amount: number; fromPromotion: boolean } | undefined {
  const candidates: { label: string; percent: number; fromPromotion: boolean }[] = [];
  if (stay.nights >= MONTHLY_NIGHTS) {
    candidates.push({ label: 'Monthly discount', percent: discounts.monthlyPercent, fromPromotion: false });
  } else if (stay.nights >= WEEKLY_NIGHTS) {
    candidates.push({ label: 'Weekly discount', percent: discounts.weeklyPercent, fromPromotion: false });
  }
  if (lastMinute !== null && stay.daysAhead <= lastMinute.withinDays) {
    candidates.push({ label: 'Last-minute discount', percent: lastMinute.percent, fromPromotion: false });
  }
  if (promotion !== undefined) {
    candidates.push({ label: 'Promotion code discount', percent: promotion.percent, fromPromotion: true });
  }

  let largest: { label: string; amount: number; fromPromotion: boolean } | undefined;
  for (const { label, percent, fromPromotion } of candidates) {
    if (percent === 0) {
      continue;
    }
    const amount = 0 - Math.floor((stay.nightsAmount * percent) / 100);
    if (largest === undefined || amount < largest.amount) {
      largest = { label, amount, fromPromotion };
    }
  }
  return largest;
}
