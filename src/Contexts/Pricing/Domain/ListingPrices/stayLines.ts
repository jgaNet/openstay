import { ExtraGuestFeeFields } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';
import { extraGuestLines, PriceLine } from '@Contexts/Pricing/Domain/ListingPrices/extraGuestLines';
import { LastMinuteDiscountFields } from '@Contexts/Pricing/Domain/ListingPrices/LastMinuteDiscount';
import { PromotionCodeOffer } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';

/** A stay of this many nights or more takes the weekly discount. */
export const WEEKLY_STAY_NIGHTS = 7;
/** A stay of this many nights or more takes the monthly discount instead of the weekly one. */
export const MONTHLY_STAY_NIGHTS = 28;

/**
 * The weekly and monthly percentages a listing states for longer stays. Listings still holds them; Booking reads them and
 * passes them here as plain values, so Pricing decides which discount applies (docs/adr/0044-the-last-minute-discount.md).
 */
export interface StandingDiscounts {
  weeklyPercent: number;
  monthlyPercent: number;
}

/** What a stay is priced with: its guests and nights, its check-in and today's day, its nights' amount in cents, and the discounts. */
export interface StayAsk {
  guests: number;
  nights: number;
  /** The first night of the stay, as YYYY-MM-DD. */
  checkIn: string;
  /** The day the stay is asked for, as YYYY-MM-DD, in UTC: notice counts from it. */
  today: string;
  /** The nights of the stay at their prices, in cents, before any discount. */
  nightsAmount: number;
  standing: StandingDiscounts;
}

/** The discount that applies to a stay: its label, the whole percentage it takes off the nights, and the code it came from, if any. */
export interface AppliedDiscount {
  label: string;
  percent: number;
  code?: string;
}

/** What a stay adds beyond its nights as Pricing prices it: the lines, and the code whose discount applies (null when none does). */
export interface StayPrice {
  lines: PriceLine[];
  code: string | null;
}

/**
 * The one discount a stay takes: the largest that applies (docs/adr/0044-the-last-minute-discount.md). A stay of 28 nights
 * or more has the monthly discount as its standing one, even at zero, and a shorter one of 7 nights or more the weekly one;
 * a shorter stay has none. The last-minute discount applies when check-in is at most its days from today, and a promotion code
 * the stay gave, when it is usable (docs/adr/0045-promotion-codes.md). On a tie the earlier candidate is kept, so the standing
 * discount keeps its place over the last-minute one, and both over a code: a code takes the place only when it is larger.
 * A discount of zero percent is no discount.
 */
export function discountOf(
  { nights, checkIn, today, standing }: Pick<StayAsk, 'nights' | 'checkIn' | 'today' | 'standing'>,
  lastMinute: LastMinuteDiscountFields | undefined,
  promotion?: PromotionCodeOffer,
): AppliedDiscount | undefined {
  const candidates: AppliedDiscount[] = [];
  if (nights >= MONTHLY_STAY_NIGHTS) candidates.push({ label: 'Monthly discount', percent: standing.monthlyPercent });
  else if (nights >= WEEKLY_STAY_NIGHTS) candidates.push({ label: 'Weekly discount', percent: standing.weeklyPercent });

  const notice = daysBetween(today, checkIn);
  if (lastMinute && notice >= 0 && notice <= lastMinute.withinDays) {
    candidates.push({ label: 'Last-minute discount', percent: lastMinute.percent });
  }

  if (promotion) candidates.push({ label: 'Promotion code', percent: promotion.percent, code: promotion.code });

  // The largest; the first of equal ones wins, so the standing discount keeps its place over the last-minute one.
  const largest = candidates.reduce<AppliedDiscount | undefined>(
    (best, candidate) => (!best || candidate.percent > best.percent ? candidate : best),
    undefined,
  );
  return largest && largest.percent > 0 ? largest : undefined;
}

/**
 * What a stay adds beyond its nights, in order: the discount that applies, on the nights only and rounded down to the cent
 * before it is made negative (10 % of 70 007 cents is −7 000), then the extra guests, which are never discounted. It also says
 * which promotion code the discount came from, when one did.
 */
export function stayPrice(
  {
    fee,
    lastMinute,
    promotion,
  }: {
    fee: ExtraGuestFeeFields | undefined;
    lastMinute: LastMinuteDiscountFields | undefined;
    promotion?: PromotionCodeOffer;
  },
  stay: StayAsk,
): StayPrice {
  const discount = discountOf(stay, lastMinute, promotion);
  // `0 - x` rather than `-x`: a discount of nothing is zero, never negative zero.
  const discountLines: PriceLine[] = discount
    ? [{ label: discount.label, for: 'host', amount: 0 - Math.floor((stay.nightsAmount * discount.percent) / 100) }]
    : [];
  return {
    lines: [...discountLines, ...extraGuestLines(fee, { guests: stay.guests, nights: stay.nights })],
    code: discount?.code ?? null,
  };
}

/** The lines a stay adds beyond its nights, as `stayPrice` gives them (docs/adr/0044-the-last-minute-discount.md). */
export function stayLines(
  input: {
    fee: ExtraGuestFeeFields | undefined;
    lastMinute: LastMinuteDiscountFields | undefined;
    promotion?: PromotionCodeOffer;
  },
  stay: StayAsk,
): PriceLine[] {
  return stayPrice(input, stay).lines;
}

/** The nights from one day to another, both as YYYY-MM-DD in UTC; negative when `to` is earlier. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
