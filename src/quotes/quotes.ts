import { clockNow } from '../clock';
import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { DAY_MS, dayOf, daysFromToday, nightsBetween } from '../dates';
import { Refusal } from '../errors';
import { dayNameOf } from '../listings/arrival-days';
import { inBookingWindow } from '../listings/booking-window';
import { checkRange, NightRange } from '../listings/calendar';
import { Currency, currencyOf } from '../listings/currencies';
import { HouseRules } from '../listings/house-rules';
import { CancellationPolicy, Listing, Listings } from '../listings/listings';
import { PromotionDiscount, promotionOf } from './promotion-codes';
import type { CardFees } from './card-fees';
import { CityTouristTaxes, CityTouristTaxRule, ruleOn, touristTaxOf } from './city-tourist-tax';

/** Who a line of a quote is for: the host, an external body such as the city, or the platform. */
export const LINE_RECIPIENTS = ['host', 'external', 'platform'] as const;
export type LineRecipient = (typeof LINE_RECIPIENTS)[number];

/** One named amount of a quote, in cents. */
export interface QuoteLine {
  label: string;
  for: LineRecipient;
  amount: number;
}

/**
 * The price of one night of a stay, in cents, as the quote priced it: the season's price where a season sets one, else the
 * listing's nightly price. Before any discount.
 */
export interface NightlyPrice {
  date: string;
  price: number;
}

/** What a traveller asks a quote for. */
export interface QuoteInput {
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  /** How many of the guests are children younger than the age the city exempts (request 91); 0 when not given. */
  children?: number;
  /** A promotion code of the listing, given by the traveller; see `Quotes.create`. */
  code?: string;
}

/**
 * A quote as its traveller reads it. The nightly prices, the lines, the total and the house rules (with the arrival and
 * departure times) are as they were when it was made; the nightly prices are in date order, one per night, and add up to
 * the nights line. `code` is the promotion code whose discount the quote applies, in capitals, or `null` when no code
 * was given or the code's discount is not the one the quote gives.
 */
export interface Quote {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  /** The guests who are children (request 91): 0 unless given, and never more than the guests. */
  children: number;
  nights: number;
  nightlyPrices: NightlyPrice[];
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: CancellationPolicy;
  houseRules: HouseRules;
  validUntil: string;
  code: string | null;
  /** The currency of the quote's amounts: the listing's, when the quote was made (request 87). */
  currency: Currency;
}

/** A quote as its traveller lists it: its stay and total, its currency, until when it is valid, and whether it still is. */
export interface QuoteSummary {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  total: number;
  currency: Currency;
  validUntil: string;
  valid: boolean;
}

/** The seconds a quote stays valid until the application says otherwise. */
export const DEFAULT_QUOTE_TTL_SECONDS = 1800;

/** Checks how long a quote is valid: a whole number of seconds, at least 1. Returns it. */
export function checkQuoteTtl(seconds: number): number {
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new Error('QUOTE_TTL_SECONDS is a whole number of seconds, at least 1');
  }
  return seconds;
}

interface Row {
  id: string;
  traveller_id: string;
  listing_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  children: number;
  nights: number;
  lines: string;
  total: number;
  cancellation_policy: CancellationPolicy;
  house_rules: string;
  valid_until: string;
  promotion_code: string | null;
  nightly_prices: string;
  currency: string;
}

/** The shortest stay that gets the weekly discount, in nights. */
export const WEEKLY_DISCOUNT_NIGHTS = 7;
/** The shortest stay that gets the monthly discount instead of the weekly one, in nights. */
export const MONTHLY_DISCOUNT_NIGHTS = 28;

/**
 * The discount line of a stay, or none. The discounts that apply to a stay are the length one (a stay of 28 nights or
 * more gets the monthly discount, one of 7 or more the weekly one, a shorter stay none) and the last-minute one (a stay
 * whose check-in is at most its `withinDays` days from today). Only the largest of them is given, as one line. The
 * discount applies to the nights only: it is their sum times the percentage, rounded down to the cent, and made negative.
 * A discount of 0 per cent is no discount, so no line. `daysAhead` is the days from today to the check-in.
 * The promotion code's discount (see `promotionOf`), when the traveller gave one, is one more of the candidates, and the
 * code is the one `code` answers: `null` when the line is another discount. Answers the line and that code.
 */
function discountLine(
  listing: Listing,
  nights: number,
  nightsTotal: number,
  daysAhead: number,
  promotion?: PromotionDiscount,
): { line: QuoteLine; code: string | null } | undefined {
  const applicable: { label: string; percent: number; code?: string }[] = [];
  const monthly = nights >= MONTHLY_DISCOUNT_NIGHTS;
  if (monthly) {
    applicable.push({ label: 'Monthly discount', percent: listing.discounts.monthlyPercent });
  } else if (nights >= WEEKLY_DISCOUNT_NIGHTS) {
    applicable.push({ label: 'Weekly discount', percent: listing.discounts.weeklyPercent });
  }
  if (listing.lastMinute && daysAhead <= listing.lastMinute.withinDays) {
    applicable.push({ label: 'Last-minute discount', percent: listing.lastMinute.percent });
  }
  // The code's discount is listed last, so of two equal percentages the other discount is given, and not the code.
  if (promotion) {
    applicable.push({ label: 'Promotion code discount', percent: promotion.percent, code: promotion.code });
  }
  // The nights are the same for each, so the largest percentage takes off the largest amount (rounding down never
  // reverses that). Of two equal percentages the one listed first is given.
  const largest = applicable.reduce<{ label: string; percent: number; code?: string } | undefined>(
    (best, candidate) => (best === undefined || candidate.percent > best.percent ? candidate : best),
    undefined,
  );
  if (largest === undefined || largest.percent === 0) {
    return undefined;
  }
  return {
    line: {
      label: largest.label,
      for: 'host',
      amount: -Math.floor((nightsTotal * largest.percent) / 100),
    },
    code: largest.code ?? null,
  };
}

/** The extra guests line of a stay, or none: the guests above `fromGuests` times the nights times the fee. Not discounted. */
function extraGuestsLine(listing: Listing, guests: number, nights: number): QuoteLine | undefined {
  const fee = listing.extraGuests;
  if (!fee || guests <= fee.fromGuests || fee.perGuestPerNight === 0) {
    return undefined;
  }
  return {
    label: 'Extra guests',
    for: 'host',
    amount: (guests - fee.fromGuests) * nights * fee.perGuestPerNight,
  };
}

/**
 * The lines of a quote for a stay: the nights at their own prices (`nightPrices`, one per night, in cents), the discount
 * for a stay that gets one (see `discountLine`), the cleaning fee, the tourist tax (see `touristTaxOf`), and the platform's share,
 * which is zero. The total is the sum of the lines. `daysAhead` is the days from today to check-in.
 * `promotion` is the promotion code the traveller gave, if any; `code` answers the code whose discount is the line given,
 * or `null`. `children` are the stay's children, and `nightRules` is the city rule that taxes each night, aligned with `nightPrices`
 * (request 91): a night with no rule, or no `nightRules` at all, is taxed as the host declared it. The tourist tax is the sum of the
 * nights' taxes (request 92). These are the listing's own lines: the card fee line, where the country passes it on, is added by
 * `priceStay`.
 */
export function priceLines(
  listing: Listing,
  guests: number,
  nightPrices: number[],
  daysAhead: number,
  promotion?: PromotionDiscount,
  children = 0,
  nightRules: readonly (CityTouristTaxRule | undefined)[] = [],
): { lines: QuoteLine[]; total: number; code: string | null } {
  const nights = nightPrices.length;
  const nightsTotal = nightPrices.reduce((sum, price) => sum + price, 0);
  const discount = discountLine(listing, nights, nightsTotal, daysAhead, promotion);
  const extra = extraGuestsLine(listing, guests, nights);
  const tax = nightPrices.reduce(
    (sum, price, night) => sum + touristTaxOf(nightRules[night], listing.touristTax, guests, children, [price]),
    0,
  );
  const lines: QuoteLine[] = [
    { label: 'Nights', for: 'host', amount: nightsTotal },
    ...(discount ? [discount.line] : []),
    { label: 'Cleaning fee', for: 'host', amount: listing.cleaningFee },
    ...(extra ? [extra] : []),
    { label: 'Tourist tax', for: 'external', amount: tax },
    { label: 'Platform share', for: 'platform', amount: 0 },
  ];
  const total = lines.reduce((sum, line) => sum + line.amount, 0);
  return { lines, total, code: discount?.code ?? null };
}

/**
 * A stay checked and priced: its nights, the price of each night, and its lines and total at the listing's terms of the
 * time it was priced. `code` is the promotion code whose discount the stay's line is, or `null`.
 */
export interface PricedStay {
  nights: number;
  nightlyPrices: NightlyPrice[];
  lines: QuoteLine[];
  total: number;
  code: string | null;
}

/**
 * Checks a stay of a published listing for `guests` guests and prices it. This is what a quote for the stay gives, and
 * what a booking whose dates change is given for its new stay. Refused when the guests are fewer than 1 or more than the
 * listing takes, the check-in is before today, the stay starts with less notice or further ahead than the booking window
 * takes, its check-in or check-out falls on a day the arrival days do not take, its length is outside the stay limits, or
 * one of its nights is blocked, booked, or held by someone other than `viewerId` (every hold, when there is no viewer).
 * The range must be checked already (see `checkRange`), and the listing published: the caller checks both. A booked night
 * is read from the database as it stands, so a booking changing its dates frees its own nights before it calls this.
 * `promotion` is the promotion code's discount the traveller gave, already read (see `promotionOf`), if any.
 * `cardFees` gives the card fee line where the listing's country passes the card fee on (request 90): the line is the last of the
 * lines, and the total includes it. Without it no line is given.
 * `stay` gives the children of the stay, 0 when not given, which are refused (422) when they are fewer than 0 or more than the
 * guests; and `cityTaxes` the tourist tax rules of the cities, whose rule for the listing's city prices the tourist tax (request 91).
 * Without `cityTaxes` the listing's own tax stands.
 */
export async function priceStay(
  listings: Listings,
  listing: Listing,
  range: NightRange,
  guests: number,
  viewerId?: string,
  promotion?: PromotionDiscount,
  cardFees?: CardFees,
  stay: { children?: number; cityTaxes?: CityTouristTaxes } = {},
): Promise<PricedStay> {
  if (!Number.isSafeInteger(guests) || guests < 1) {
    throw new Refusal(422, 'the guests are at least 1');
  }
  if (guests > listing.capacity) {
    throw new Refusal(422, `the listing takes ${listing.capacity} guests at most`);
  }
  const children = stay.children ?? 0;
  if (!Number.isSafeInteger(children) || children < 0 || children > guests) {
    throw new Refusal(422, 'the children are from 0 to the guests');
  }
  const today = Math.floor(clockNow() / DAY_MS) * DAY_MS;
  if ((dayOf(range.from) ?? NaN) < today) {
    throw new Refusal(422, 'the check-in is before today');
  }
  const days = daysFromToday(dayOf(range.from) ?? NaN);
  const { minNoticeDays, maxAdvanceDays } = listing.bookingWindow;
  if (!inBookingWindow(listing.bookingWindow, days)) {
    throw new Refusal(
      422,
      `the listing takes stays starting from ${minNoticeDays} to ${maxAdvanceDays} days from today, not ${days}`,
    );
  }
  const checkInDay = dayNameOf(dayOf(range.from) ?? NaN);
  const checkOutDay = dayNameOf(dayOf(range.to) ?? NaN);
  if (!listing.arrivalDays.checkInDays.includes(checkInDay)) {
    throw new Refusal(
      422,
      `the listing takes stays starting on ${listing.arrivalDays.checkInDays.join(', ')}, not on ${checkInDay}`,
    );
  }
  if (!listing.arrivalDays.checkOutDays.includes(checkOutDay)) {
    throw new Refusal(
      422,
      `the listing takes stays ending on ${listing.arrivalDays.checkOutDays.join(', ')}, not on ${checkOutDay}`,
    );
  }
  const nights = nightsBetween(range.from, range.to);
  if (nights < listing.minNights || nights > listing.maxNights) {
    throw new Refusal(
      422,
      `the listing takes stays from ${listing.minNights} to ${listing.maxNights} nights, not ${nights}`,
    );
  }
  if (await listings.hasUnavailableNight(listing.id, range, viewerId)) {
    throw new Refusal(409, 'one of the nights cannot be booked');
  }
  const nightly = await listings.nightPrices(listing, range);
  const nightlyPrices = nightly.map(night => ({ date: night.date, price: night.nightlyPrice }));
  const nightPrices = nightly.map(night => night.nightlyPrice);
  const cityRules = (await stay.cityTaxes?.rulesOf(listing.city)) ?? [];
  const nightRules = nightly.map(night => ruleOn(cityRules, night.date));
  const priced = priceLines(listing, guests, nightPrices, days, promotion, children, nightRules);
  const cardFee = await cardFees?.lineFor(listing.country, listing.currency, priced.total);
  if (cardFee === undefined) {
    return { nights, nightlyPrices, ...priced };
  }
  return {
    nights,
    nightlyPrices,
    lines: [...priced.lines, cardFee],
    total: priced.total + cardFee.amount,
    code: priced.code,
  };
}

/**
 * The quotes the application gives, in the database it was given. A quote is a snapshot: once made, it is
 * read back exactly as it was, whatever the host changes afterwards. Only the traveller who asked reads it.
 */
export class Quotes {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
    private readonly ttlSeconds: number = DEFAULT_QUOTE_TTL_SECONDS,
    private readonly cardFees?: CardFees,
    private readonly cityTaxes?: CityTouristTaxes,
  ) {}

  /**
   * Makes a quote for a traveller and answers its id. Refused when the listing is not published, the traveller
   * hosts it, or the stay is refused as `priceStay` refuses it. A listing the traveller may not see is a 404, as it is
   * elsewhere.
   *
   * A `code` the traveller gives must be a code of the listing with a use left (see `promotionOf`), or the quote is refused.
   * Its discount is one more candidate for the listing's largest discount: the quote keeps the code only when that discount
   * is the one it gives, otherwise its `code` is `null` and it gives the other discount as it would without a code.
   * Its `children` (request 91) are 0 unless given; the tourist tax is the city's rule as it is when the quote is made.
   */
  async create(travellerId: string, input: QuoteInput): Promise<string> {
    const range = checkRange({ from: input.checkIn, to: input.checkOut }, 422);
    const listing = await this.listings.get(input.listingId, travellerId);
    if (!(await this.listings.onOffer(listing))) {
      throw new Refusal(409, 'the listing is not published');
    }
    if (listing.hostId === travellerId) {
      throw new Refusal(403, 'the host of a listing cannot quote its own stay');
    }
    const promotion = input.code === undefined ? undefined : await promotionOf(this.database, listing.id, input.code);
    const children = input.children ?? 0;
    const { nights, nightlyPrices, lines, total, code } = await priceStay(
      this.listings,
      listing,
      range,
      input.guests,
      travellerId,
      promotion,
      this.cardFees,
      { children, cityTaxes: this.cityTaxes },
    );
    const now = clockNow();
    const id = randomUUID();
    await this.database
      .prepare(
        `INSERT INTO quotes (id, traveller_id, listing_id, check_in, check_out, guests, children, nights, lines, total,
                             cancellation_policy, house_rules, created_at, valid_until, promotion_code, nightly_prices, currency)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        travellerId,
        listing.id,
        range.from,
        range.to,
        input.guests,
        children,
        nights,
        JSON.stringify(lines),
        total,
        listing.cancellationPolicy,
        JSON.stringify(listing.houseRules),
        new Date(now).toISOString(),
        new Date(now + this.ttlSeconds * 1000).toISOString(),
        code,
        JSON.stringify(nightlyPrices),
        listing.currency,
      );
    return id;
  }

  /**
   * The quotes a traveller asked for, the most recently given first. A quote is valid until its `validUntil`, whether or
   * not it was booked since; `valid` is false once that time has passed.
   */
  async mine(travellerId: string): Promise<QuoteSummary[]> {
    const rows = await this.database
      .prepare('SELECT * FROM quotes WHERE traveller_id = ? ORDER BY created_at DESC, seq DESC')
      .all<Row>(travellerId);
    const now = clockNow();
    return rows.map(row => ({
      id: row.id,
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      total: row.total,
      currency: currencyOf(row.currency),
      validUntil: row.valid_until,
      valid: Date.parse(row.valid_until) > now,
    }));
  }

  /** The quote, when `viewerId` asked for it. Any other viewer, or an unknown id, gets a 404. */
  async get(id: string, viewerId: string): Promise<Quote> {
    const row = await this.database
      .prepare('SELECT * FROM quotes WHERE id = ? AND traveller_id = ?')
      .get<Row>(id, viewerId);
    if (!row) {
      throw new Refusal(404, 'there is no such quote');
    }
    return {
      id: row.id,
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      children: row.children,
      nights: row.nights,
      nightlyPrices: JSON.parse(row.nightly_prices) as NightlyPrice[],
      lines: JSON.parse(row.lines) as QuoteLine[],
      total: row.total,
      cancellationPolicy: row.cancellation_policy,
      houseRules: JSON.parse(row.house_rules) as HouseRules,
      validUntil: row.valid_until,
      code: row.promotion_code,
      currency: currencyOf(row.currency),
    };
  }
}
