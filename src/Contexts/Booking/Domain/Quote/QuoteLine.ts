/** Whom a line of a quote is for: the host, someone outside (the city's tourist tax), or OpenStay. */
export type QuoteLineFor = 'host' | 'external' | 'platform';
export const QUOTE_LINE_FOR: readonly QuoteLineFor[] = ['host', 'external', 'platform'];

/** One euro amount of a quote, in cents, named and said whom it is for. */
export interface QuoteLine {
  label: string;
  for: QuoteLineFor;
  amount: number;
}

/** The terms of a listing a quote freezes: what it costs today and under which policy. */
export interface QuotedTerms {
  nightlyPrice: number;
  cleaningFee: number;
  touristTax: number;
  cancellationPolicy: string;
}

/**
 * The lines of a stay, always these four in this order: the nights for the host, the cleaning fee for
 * the host, the tourist tax (guests × nights × the tax) for the city, and OpenStay's share, zero.
 */
export function linesOf(terms: QuotedTerms, nights: number, guests: number): QuoteLine[] {
  return [
    { label: 'Nights', for: 'host', amount: nights * terms.nightlyPrice },
    { label: 'Cleaning fee', for: 'host', amount: terms.cleaningFee },
    { label: 'Tourist tax', for: 'external', amount: guests * nights * terms.touristTax },
    { label: 'Platform fee', for: 'platform', amount: 0 },
  ];
}
