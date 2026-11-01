import { QuoteReadModel } from '@Contexts/Booking/Application/ReadModel/QuoteReadModel';
import { quoteValidAt } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * A quote as its traveller lists it (ADR 29): what it is for and what it costs, until when it is given, and whether it is still
 * valid. A quote booked is listed as well, and stays as valid as it was: booking it does not change its validity.
 */
export interface QuoteSummary {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  total: number;
  validUntil: string;
  valid: boolean;
}

/** The quote as it shows at `at`: valid while `at` is before its `validUntil`. */
export function quoteSummaryShownAt(quote: QuoteReadModel, at: string): QuoteSummary {
  return {
    id: quote.id,
    listingId: quote.listingId,
    checkIn: quote.checkIn,
    checkOut: quote.checkOut,
    guests: quote.guests,
    total: quote.total,
    validUntil: quote.validUntil,
    valid: quoteValidAt(quote, at),
  };
}
