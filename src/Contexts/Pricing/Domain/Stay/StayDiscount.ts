import { PriceLine } from '@Contexts/Pricing/Domain/ListingPrices/PricingReadModels';

/** The discounts a listing states, each a whole percentage from 0 to 50: 0 until its host sets them. */
export interface StayDiscounts {
  weeklyPercent: number;
  monthlyPercent: number;
}

/** A stay of this many nights or more takes the weekly discount. */
export const WEEKLY_FROM_NIGHTS = 7;
/** A stay of this many nights or more takes the monthly discount instead of the weekly one. */
export const MONTHLY_FROM_NIGHTS = 28;

/**
 * The discount a stay takes, as a line of its price, or `null` when none applies. A stay of 28 nights or more takes the
 * monthly discount, and it replaces the weekly one: a monthly discount of 0 is no discount, not the weekly one. A stay of
 * 7 nights or more takes the weekly discount; a shorter stay takes none. The discount is on the nights' amount only, and
 * its amount is rounded down to the cent before it is made negative: 10 % of 70 007 cents is −7 000. A percentage of 0 is
 * no line at all.
 */
export function stayDiscountLine(nights: number, nightsAmount: number, discounts: StayDiscounts): PriceLine | null {
  const { label, percent } =
    nights >= MONTHLY_FROM_NIGHTS
      ? { label: 'Monthly discount', percent: discounts.monthlyPercent }
      : nights >= WEEKLY_FROM_NIGHTS
        ? { label: 'Weekly discount', percent: discounts.weeklyPercent }
        : { label: '', percent: 0 };
  if (percent === 0) return null;
  return { label, for: 'host', amount: -Math.floor((nightsAmount * percent) / 100) };
}
