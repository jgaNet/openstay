import { QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteLine';

/** A quote as a screen reads it, with whom it was given to; who may read it is the query handler's rule. */
export interface QuoteView {
  id: string;
  travellerId: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  nights: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: string;
  validUntil: string;
}

export interface IQuoteQueries {
  /** The quote, or null. */
  findQuote(id: string): Promise<QuoteView | null>;
}
