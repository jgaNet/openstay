import { ExtraGuestFeeFields } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';

/** One named amount of a stay's price beyond its nights, for the host. Booking turns it into a line of its quote. */
export interface PriceLine {
  label: string;
  for: 'host';
  amount: number;
}

/** The label of the line the extra guests add to a quote. */
export const EXTRA_GUESTS_LABEL = 'Extra guests';

/**
 * The price a stay adds for its extra guests: the guests above the ones the fee includes, times the nights, times the fee
 * per guest per night. A stay of no more guests than the fee includes, a fee of zero, or no fee at all has no line.
 * The line is not discounted: a discount applies to the nights alone (Booking's quote).
 */
export function extraGuestLines(
  fee: ExtraGuestFeeFields | undefined,
  { guests, nights }: { guests: number; nights: number },
): PriceLine[] {
  if (!fee || fee.perGuestPerNight === 0) return [];
  const extra = Math.max(0, guests - fee.fromGuests);
  if (extra === 0 || nights === 0) return [];
  return [{ label: EXTRA_GUESTS_LABEL, for: 'host', amount: extra * nights * fee.perGuestPerNight }];
}
