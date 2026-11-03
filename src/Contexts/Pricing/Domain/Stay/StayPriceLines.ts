import { PriceLine } from '@Contexts/Pricing/Domain/ListingPrices/PricingReadModels';

import { LastMinuteTerms, stayDiscountLine, StayDiscounts } from './StayDiscount';

/** The extra guest fee a listing states, as a stay reads it. */
export interface StayExtraGuests {
  fromGuests: number;
  perGuestPerNight: number;
}

/**
 * What a stay costs, as the lines Pricing states: the nights for the host, the discount that applies to them (ADR 19, ADR 46), and
 * the extra guests above the number the listing includes (ADR 45). The discount is on the nights only, and the extra guests are
 * never discounted. A stay whose guests do not pass the number the listing includes, or a fee of 0, has no extra line.
 */
export function stayPriceLines({
  nights,
  guests,
  daysToCheckIn,
  nightsAmount,
  discounts,
  lastMinute,
  extraGuests,
}: {
  nights: number;
  guests: number;
  daysToCheckIn: number;
  nightsAmount: number;
  discounts: StayDiscounts;
  lastMinute: LastMinuteTerms | null;
  extraGuests: StayExtraGuests | null;
}): PriceLine[] {
  const lines: PriceLine[] = [{ label: 'Nights', for: 'host', amount: nightsAmount }];
  const discount = stayDiscountLine({ nights, daysToCheckIn, nightsAmount, discounts, lastMinute });
  if (discount) lines.push(discount);

  const extra = extraGuestsLine({ nights, guests, extraGuests });
  if (extra) lines.push(extra);
  return lines;
}

/** The extra guests line of a stay, or `null` when the stay has none. */
export function extraGuestsLine({
  nights,
  guests,
  extraGuests,
}: {
  nights: number;
  guests: number;
  extraGuests: StayExtraGuests | null;
}): PriceLine | null {
  if (!extraGuests || extraGuests.perGuestPerNight === 0) return null;
  const above = guests - extraGuests.fromGuests;
  if (above <= 0) return null;
  return { label: 'Extra guests', for: 'host', amount: above * nights * extraGuests.perGuestPerNight };
}
