import { IResult } from '@Architecture/Domain';

import { QuoteLine, QuoteNight } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

/**
 * A stay as a price is asked for it: its check-in, its check-out (not included), its guests, how many of them are children, the city
 * the listing is in, whose tourist tax rules (feature 91, ADR 90; feature 92, ADR 91) are asked for it, and the listing's own tourist tax
 * per guest and night, which the nights no rule of the city covers are taxed at.
 */
export interface PricedStay {
  checkIn: string;
  checkOut: string;
  guests: number;
  children: number;
  city: string;
  touristTax: number;
}

/**
 * What a stay costs as Pricing states it: its lines, the price of each of its nights before any discount (the nights line is their
 * sum), and the promotion code (in capitals) when that code's discount is the one applied (ADR 47).
 */
export interface PricedLines {
  lines: QuoteLine[];
  nightlyPrices: QuoteNight[];
  promotionCode: string | null;
  /** The tourist tax of the stay in cents, each night by the city's rule in force on it, the listing's figure for the nights none covers (feature 92, ADR 91). */
  touristTax: number;
}

/**
 * What a stay costs, asked of Pricing through a port Booking owns (ADR 45): the lines Pricing states for the stay's nights, the
 * discount that applies to them (the largest one, ADR 46, and a promotion code the stay is given with, ADR 47) and the extra guests
 * above the number the listing includes. Booking adds what is its own (the cleaning fee, the tourist tax and the platform's share),
 * and freezes every line in the quote, so that a stay given is kept as it was given. `nightlyPrice` is the listing's own price, as
 * the listing's terms state it. `at` is the moment the stay is priced: a last-minute discount counts its days from that day to the
 * check-in, as the notice of a stay does (request 17). A code the listing does not have, or has no use left, is a failed Result.
 *
 * A booking made from a quote with a code takes one use of it through `takeCodeUse`, in a transaction of Pricing's own, and gives it
 * back through `giveBackCodeUse` when the booking is then refused (ADR 47).
 */
export interface IStayPrices {
  linesOf(
    listingId: string,
    nightlyPrice: number,
    stay: PricedStay,
    at: Date,
    code: string | null,
  ): Promise<IResult<PricedLines>>;
  /**
   * The card fee a stay's quote passes on to the traveller (feature 90, ADR 89), asked of Pricing: the fee of the provider on the whole
   * payment, card fee included, when the listing's country is one where an administrator says the law allows it, or `null` when it is
   * not (and the quote has no such line). `total` is the sum of the quote's other lines, in `currency`. A failed Result is the provider
   * not answering, or there being none: the quote is refused with the provider's own refusal.
   */
  cardFeeOf(country: string, currency: string, total: number): Promise<IResult<number | null>>;
  takeCodeUse(listingId: string, code: string): Promise<IResult<undefined>>;
  giveBackCodeUse(listingId: string, code: string): Promise<IResult<undefined>>;
}
