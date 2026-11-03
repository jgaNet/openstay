import { QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

/** A stay as a price is asked for it: its check-in, its check-out (not included) and its guests. */
export interface PricedStay {
  checkIn: string;
  checkOut: string;
  guests: number;
}

/**
 * What a stay costs, asked of Pricing through a port Booking owns (ADR 45): the lines Pricing states for the stay's nights, the
 * discount that applies to them (the largest one, ADR 46) and the extra guests above the number the listing includes. Booking adds
 * what is its own (the cleaning fee, the tourist tax and the platform's share), and freezes every line in the quote, so that a stay
 * given is kept as it was given. `nightlyPrice` is the listing's own price, as the listing's terms state it. `at` is the moment the
 * stay is priced: a last-minute discount counts its days from that day to the check-in, as the notice of a stay does (request 17).
 */
export interface IStayPrices {
  linesOf(listingId: string, nightlyPrice: number, stay: PricedStay, at: Date): Promise<QuoteLine[]>;
}
