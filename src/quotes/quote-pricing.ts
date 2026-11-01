import type { Listing } from '../listings/listing';
import { MONTHLY_STAY_NIGHTS, WEEKLY_STAY_NIGHTS } from '../listings/discounts';
import type { QuoteLine } from './quote';

/**
 * The discount line of a stay of `nights` nights whose nights cost `nightsAmount` cents in all, or undefined when no
 * discount applies. A stay of 28 nights or more gets the monthly discount, one of 7 nights or more the weekly one, and a
 * shorter one none. The discount is a percentage of the nights alone, rounded down to the cent, and is negative.
 */
function discountLine(listing: Listing, nights: number, nightsAmount: number): QuoteLine | undefined {
  if (nights < WEEKLY_STAY_NIGHTS) {
    return undefined;
  }
  const monthly = nights >= MONTHLY_STAY_NIGHTS;
  const percent = monthly ? listing.discounts.monthlyPercent : listing.discounts.weeklyPercent;
  const amount = -Math.floor((nightsAmount * percent) / 100);
  return amount === 0 ? undefined : { label: monthly ? 'Monthly discount' : 'Weekly discount', for: 'host', amount };
}

/**
 * The lines of a stay of one night for each of `nightPrices` (the price of each night, in cents) for `guests` guests,
 * and their total, in cents. The nights and the cleaning fee are for the host; the tourist tax is an external fee, per
 * guest and per night; the platform takes nothing. A long-stay discount the stay earns is a host line of its own, after
 * the nights. Every line is there, even when its amount is 0, except a discount: a stay with none has no such line.
 */
export function priceStay(
  listing: Listing,
  nightPrices: readonly number[],
  guests: number,
): { lines: QuoteLine[]; total: number } {
  const nights = nightPrices.length;
  const nightsAmount = nightPrices.reduce((sum, price) => sum + price, 0);
  const discount = discountLine(listing, nights, nightsAmount);
  const lines: QuoteLine[] = [
    { label: 'Nights', for: 'host', amount: nightsAmount },
    ...(discount ? [discount] : []),
    { label: 'Cleaning fee', for: 'host', amount: listing.cleaningFee },
    { label: 'Tourist tax', for: 'external', amount: guests * nights * listing.touristTax },
    { label: 'OpenStay fee', for: 'platform', amount: 0 },
  ];
  return { lines, total: lines.reduce((sum, line) => sum + line.amount, 0) };
}
