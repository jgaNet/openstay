import type { Listing } from '../listings/listing';
import type { QuoteLine } from './quote';

/**
 * The lines of a stay of `nights` nights for `guests` guests, and their total, in cents. The nights and the cleaning fee
 * are for the host; the tourist tax is an external fee, per guest and per night; the platform takes nothing. Every line
 * is there, even when its amount is 0.
 */
export function priceStay(listing: Listing, nights: number, guests: number): { lines: QuoteLine[]; total: number } {
  const lines: QuoteLine[] = [
    { label: 'Nights', for: 'host', amount: nights * listing.nightlyPrice },
    { label: 'Cleaning fee', for: 'host', amount: listing.cleaningFee },
    { label: 'Tourist tax', for: 'external', amount: guests * nights * listing.touristTax },
    { label: 'OpenStay fee', for: 'platform', amount: 0 },
  ];
  return { lines, total: lines.reduce((sum, line) => sum + line.amount, 0) };
}
