import { IResult } from '@Architecture/Domain';

import { QuoteLine, QuoteNight } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

/** A stay as a price is asked for it: its check-in, its check-out (not included) and its guests. */
export interface PricedStay {
  checkIn: string;
  checkOut: string;
  guests: number;
}

/**
 * What a stay costs as Pricing states it: its lines, the price of each of its nights before any discount (the nights line is their
 * sum), and the promotion code (in capitals) when that code's discount is the one applied (ADR 47).
 */
export interface PricedLines {
  lines: QuoteLine[];
  nightlyPrices: QuoteNight[];
  promotionCode: string | null;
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
  takeCodeUse(listingId: string, code: string): Promise<IResult<undefined>>;
  giveBackCodeUse(listingId: string, code: string): Promise<IResult<undefined>>;
}
