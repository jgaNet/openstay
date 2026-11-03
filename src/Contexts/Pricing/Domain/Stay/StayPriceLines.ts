import { PriceLine } from '@Contexts/Pricing/Domain/ListingPrices/PricingReadModels';

import { LastMinuteTerms, PromotionCodeTerms, stayDiscount, StayDiscounts } from './StayDiscount';

/** The extra guest fee a listing states, as a stay reads it. */
export interface StayExtraGuests {
  fromGuests: number;
  perGuestPerNight: number;
}

/** What a stay costs, as the lines Pricing states, and whether the promotion code given with it is the discount that applies. */
export interface StayPricing {
  lines: PriceLine[];
  promotionCodeApplied: boolean;
}

/**
 * What a stay costs, as the lines Pricing states: the nights for the host, the discount that applies to them (ADR 19, ADR 46, ADR
 * 47), and the extra guests above the number the listing includes (ADR 45). The discount is on the nights only, and the extra guests
 * are never discounted. A stay whose guests do not pass the number the listing includes, or a fee of 0, has no extra line.
 */
export function stayPricing({
  nights,
  guests,
  daysToCheckIn,
  nightsAmount,
  discounts,
  lastMinute,
  extraGuests,
  promotionCode = null,
}: {
  nights: number;
  guests: number;
  daysToCheckIn: number;
  nightsAmount: number;
  discounts: StayDiscounts;
  lastMinute: LastMinuteTerms | null;
  extraGuests: StayExtraGuests | null;
  promotionCode?: PromotionCodeTerms | null;
}): StayPricing {
  const lines: PriceLine[] = [{ label: 'Nights', for: 'host', amount: nightsAmount }];
  const discount = stayDiscount({ nights, daysToCheckIn, nightsAmount, discounts, lastMinute, promotionCode });
  if (discount.line) lines.push(discount.line);

  const extra = extraGuestsLine({ nights, guests, extraGuests });
  if (extra) lines.push(extra);
  return { lines, promotionCodeApplied: discount.viaCode };
}

/** The lines of a stay without a promotion code: see `stayPricing`. */
export function stayPriceLines(args: Parameters<typeof stayPricing>[0]): PriceLine[] {
  return stayPricing(args).lines;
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
