import type { Listing } from '../listings/listing';
import { MONTHLY_STAY_NIGHTS, WEEKLY_STAY_NIGHTS } from '../listings/discounts';
import { appliesLastMinute } from '../listings/last-minute';
import type { Promotion } from '../promotions/promotion-code';
import type { QuoteLine } from './quote';

/** A discount a stay earns: its line label, its percentage of the nights, and the promotion code it comes from, if any. */
interface EarnedDiscount {
  readonly label: string;
  readonly percent: number;
  readonly code?: string;
}

/** The label of the line a promotion code's discount is given on. */
const PROMOTION_LABEL = 'Promotion discount';

/**
 * The long-stay discount a stay of `nights` nights earns: the monthly one from 28 nights, the weekly one from 7, none for a
 * shorter stay.
 */
function longStayDiscount(listing: Listing, nights: number): EarnedDiscount | undefined {
  if (nights < WEEKLY_STAY_NIGHTS) {
    return undefined;
  }
  return nights >= MONTHLY_STAY_NIGHTS
    ? { label: 'Monthly discount', percent: listing.discounts.monthlyPercent }
    : { label: 'Weekly discount', percent: listing.discounts.weeklyPercent };
}

/**
 * The discount line of a stay of `nights` nights, checking in `daysNotice` days from today, whose nights cost `nightsAmount`
 * cents in all, and the promotion code the stay gives, if any: the line, or undefined when no discount applies, and the
 * code when its discount is the one given. A stay gets one discount only: the largest of the long-stay one it earns, the
 * last-minute one and the promotion code's, on a tie the long-stay one, then the last-minute one, and the code last. It is
 * a percentage of the nights alone, rounded down to the cent, and is negative.
 */
function discountLine(
  listing: Listing,
  nights: number,
  nightsAmount: number,
  daysNotice: number,
  promotion: Promotion | undefined,
): { line: QuoteLine | undefined; code: string | null } {
  const { lastMinute } = listing;
  const lastMinuteEarned: EarnedDiscount | undefined =
    lastMinute !== null && appliesLastMinute(lastMinute, daysNotice)
      ? { label: 'Last-minute discount', percent: lastMinute.percent }
      : undefined;
  const promotionEarned: EarnedDiscount | undefined = promotion
    ? { label: PROMOTION_LABEL, percent: promotion.percent, code: promotion.code }
    : undefined;
  let largest = longStayDiscount(listing, nights);
  if (lastMinuteEarned && (!largest || lastMinuteEarned.percent > largest.percent)) {
    largest = lastMinuteEarned;
  }
  if (promotionEarned && (!largest || promotionEarned.percent > largest.percent)) {
    largest = promotionEarned;
  }
  if (!largest) {
    return { line: undefined, code: null };
  }
  const amount = -Math.floor((nightsAmount * largest.percent) / 100);
  if (amount === 0) {
    return { line: undefined, code: null };
  }
  return { line: { label: largest.label, for: 'host', amount }, code: largest.code ?? null };
}

/**
 * The extra-guest line of a stay of `nights` nights for `guests` guests at `listing`, or undefined when there is none: a
 * listing with no extra guests declared, a fee of 0, or a stay for no more guests than the price includes. Its amount is
 * the guests above the included ones, times the nights, times the fee. It is a host line, and no discount applies to it.
 */
function extraGuestsLine(listing: Listing, nights: number, guests: number): QuoteLine | undefined {
  const extra = listing.extraGuests;
  if (extra === null || extra.perGuestPerNight === 0 || guests <= extra.fromGuests) {
    return undefined;
  }
  return {
    label: 'Extra guests',
    for: 'host',
    amount: (guests - extra.fromGuests) * nights * extra.perGuestPerNight,
  };
}

/**
 * The lines of a stay of one night for each of `nightPrices` (the price of each night, in cents) for `guests` guests,
 * checking in `daysNotice` days from today, and their total, in cents. The nights and the cleaning fee are for the host;
 * the tourist tax is an external fee, per guest and per night; the platform takes nothing. A discount the stay earns is a
 * host line of its own, after the nights, and so is the fee for extra guests the stay earns. Every line is there, even
 * when its amount is 0, except a discount and an extra-guest fee: a stay with none has no such line. `code` is the
 * promotion code `promotion` whose discount the stay has, or null when it has none of it.
 */
export function priceStay(
  listing: Listing,
  nightPrices: readonly number[],
  guests: number,
  daysNotice: number,
  promotion?: Promotion,
): { lines: QuoteLine[]; total: number; code: string | null } {
  const nights = nightPrices.length;
  const nightsAmount = nightPrices.reduce((sum, price) => sum + price, 0);
  const discount = discountLine(listing, nights, nightsAmount, daysNotice, promotion);
  const extra = extraGuestsLine(listing, nights, guests);
  const lines: QuoteLine[] = [
    { label: 'Nights', for: 'host', amount: nightsAmount },
    ...(discount.line ? [discount.line] : []),
    ...(extra ? [extra] : []),
    { label: 'Cleaning fee', for: 'host', amount: listing.cleaningFee },
    { label: 'Tourist tax', for: 'external', amount: guests * nights * listing.touristTax },
    { label: 'OpenStay fee', for: 'platform', amount: 0 },
  ];
  return { lines, total: lines.reduce((sum, line) => sum + line.amount, 0), code: discount.code };
}
