import { PriceLine } from '@Contexts/Pricing/Domain/ListingPrices/PricingReadModels';

/** The discounts a listing states, each a whole percentage from 0 to 50: 0 until its host sets them. */
export interface StayDiscounts {
  weeklyPercent: number;
  monthlyPercent: number;
}

/** The last-minute discount a listing states: a stay starting at most `withinDays` days from today takes `percent`. */
export interface LastMinuteTerms {
  withinDays: number;
  percent: number;
}

/** A stay of this many nights or more takes the weekly discount. */
export const WEEKLY_FROM_NIGHTS = 7;
/** A stay of this many nights or more takes the monthly discount instead of the weekly one. */
export const MONTHLY_FROM_NIGHTS = 28;

interface Candidate {
  label: string;
  percent: number;
}

/**
 * The discount a stay takes, as a line of its price, or `null` when none applies. The stay's own discount is the monthly one for
 * 28 nights or more, which replaces the weekly one (a monthly discount of 0 is no discount, not the weekly one), the weekly one
 * for 7 nights or more, and none for a shorter stay. The last-minute discount applies to a stay that starts from today up to
 * `withinDays` days ahead (`daysToCheckIn`, counted as request 17 counts them). A stay that could take both takes the larger one
 * only, as one line; on a tie the stay's own discount is kept. The discount is on the nights' amount only, and its amount is
 * rounded down to the cent before it is made negative: 10 % of 70 007 cents is −7 000. A percentage of 0 is no line at all.
 */
export function stayDiscountLine({
  nights,
  daysToCheckIn,
  nightsAmount,
  discounts,
  lastMinute,
}: {
  nights: number;
  daysToCheckIn: number;
  nightsAmount: number;
  discounts: StayDiscounts;
  lastMinute: LastMinuteTerms | null;
}): PriceLine | null {
  const own = ownDiscount(nights, discounts);
  const lastMinuteApplies = lastMinute !== null && daysToCheckIn >= 0 && daysToCheckIn <= lastMinute.withinDays;
  const candidate = largest(
    own,
    lastMinuteApplies ? { label: 'Last-minute discount', percent: lastMinute.percent } : null,
  );
  if (!candidate || candidate.percent === 0) return null;
  return { label: candidate.label, for: 'host', amount: -Math.floor((nightsAmount * candidate.percent) / 100) };
}

function ownDiscount(nights: number, discounts: StayDiscounts): Candidate | null {
  if (nights >= MONTHLY_FROM_NIGHTS) return { label: 'Monthly discount', percent: discounts.monthlyPercent };
  if (nights >= WEEKLY_FROM_NIGHTS) return { label: 'Weekly discount', percent: discounts.weeklyPercent };
  return null;
}

/** The larger of the two, the stay's own on a tie: a larger percentage is a larger amount, as the nights are the same. */
function largest(own: Candidate | null, lastMinute: Candidate | null): Candidate | null {
  if (!own) return lastMinute;
  if (!lastMinute) return own;
  return lastMinute.percent > own.percent ? lastMinute : own;
}
