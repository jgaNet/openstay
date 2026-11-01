import type { Listing } from '../listings/listing';
import type { QuoteLine } from './quote';

/**
 * The lines of a stay of one night for each of `nightPrices` (the price of each night, in cents) for `guests` guests,
 * and their total, in cents. The nights and the cleaning fee are for the host; the tourist tax is an external fee, per
 * guest and per night; the platform takes nothing. Every line is there, even when its amount is 0.
 */
export function priceStay(
  listing: Listing,
  nightPrices: readonly number[],
  guests: number,
): { lines: QuoteLine[]; total: number } {
  const nights = nightPrices.length;
  const lines: QuoteLine[] = [
    { label: 'Nights', for: 'host', amount: nightPrices.reduce((sum, price) => sum + price, 0) },
    { label: 'Cleaning fee', for: 'host', amount: listing.cleaningFee },
    { label: 'Tourist tax', for: 'external', amount: guests * nights * listing.touristTax },
    { label: 'OpenStay fee', for: 'platform', amount: 0 },
  ];
  return { lines, total: lines.reduce((sum, line) => sum + line.amount, 0) };
}
