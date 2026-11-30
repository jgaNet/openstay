/** Who a line of a quote is for: the host, the city (a tax collected for it), or the platform, which takes nothing. */
export type QuoteFor = 'host' | 'external' | 'platform';

/** One named amount of a quote, in cents. */
export interface QuoteLine {
  label: string;
  for: QuoteFor;
  amount: number;
}

/**
 * The price of one night of a stay as the quote priced it, before any discount: a season's price for it, or the listing's nightly
 * price. The nights of a quote add up to its nights line; a quote keeps them as they were given, like its lines.
 */
export interface QuoteNight {
  /** The night, YYYY-MM-DD. */
  date: string;
  /** The price of the night, in cents. */
  price: number;
}

/**
 * The house rules of a listing as a quote or a booking keeps them: whether pets, smoking and events are allowed, and the
 * times guests may arrive from and must leave before, as HH:MM. Copied as they were when the quote was given.
 */
export interface HouseRules {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}

/** A quote as a screen reads it: the lines it was given with, frozen when it was given. */
export interface QuoteView {
  id: string;
  listingId: string;
  /** Who asked for the quote; only they read it. The HTTP answer does not show it. */
  travellerId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  /** The children among the guests, 0 when none are given (feature 91). */
  children: number;
  nights: number;
  lines: QuoteLine[];
  /** The price of each night of the stay, in date order, before any discount: they add up to the nights line. */
  nightlyPrices: QuoteNight[];
  total: number;
  cancellationPolicy: string;
  /** The house rules the listing showed when the quote was given. */
  houseRules: HouseRules;
  /** When the quote stops being valid, as an ISO instant. */
  validUntil: string;
  /** The promotion code (in capitals) whose discount the quote applied, or `null` (ADR 47). */
  code: string | null;
  /** The currency every amount of the quote is in, ISO 4217 (ADR 86). */
  currency: string;
  /** What binds an approval to this quote (ADR 100): the digest of its binding content, which the booking's handler recomputes. */
  digest: string;
}

/** The total of a quote: the sum of its lines, in cents. */
export function totalOf(lines: QuoteLine[]): number {
  return lines.reduce((sum, line) => sum + line.amount, 0);
}

/** The label of the line that passes the provider's card fee on to the traveller (feature 90). */
export const CARD_FEE_LABEL = 'cardFee';

/** The card fee a quote passes on to the traveller: its `cardFee` line, in cents; 0 for a quote without one (feature 90). */
export function cardFeeOf(lines: QuoteLine[]): number {
  return lines.reduce((sum, line) => sum + (line.label === CARD_FEE_LABEL ? line.amount : 0), 0);
}

/** The tourist tax a quote carries for its city: the lines a city takes (`external`), the card fee not among them, in cents (ADR 42). */
export function touristTaxOf(lines: QuoteLine[]): number {
  return lines.reduce(
    (sum, line) => sum + (line.for === 'external' && line.label !== CARD_FEE_LABEL ? line.amount : 0),
    0,
  );
}

/**
 * Whether a quote is still valid at `at`: it is not past its `validUntil`, whether or not it was booked. The same rule
 * that refuses to book an expired quote (`Booking.book`), so a list and a booking agree on what expired means.
 */
export function isValidAt(validUntil: string, at: Date): boolean {
  return new Date(validUntil).getTime() > at.getTime();
}

/** A quote in a traveller's list of their quotes, with whether it is still valid at the time the list was read. */
/**
 * What a stay would cost, read by anyone and kept by nobody (ADR 102): the same lines a quote would have at `at`, the card fee
 * included where the country passes it on, in the listing's currency. It is not a quote: nothing is held, nothing expires, and a
 * booking is made from a quote a signed-in traveller asked for.
 */
export interface StayPriceView {
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  children: number;
  nights: number;
  lines: QuoteLine[];
  nightlyPrices: QuoteNight[];
  total: number;
  currency: string;
  cancellationPolicy: string;
  houseRules: HouseRules;
  /** The promotion code (in capitals) whose discount the price applied, or `null`. */
  code: string | null;
  /** The instant the price was read at, as an ISO instant: the rates, the seasons and the taxes are those in force then. */
  at: string;
}

export interface MyQuoteView extends QuoteView {
  valid: boolean;
}
