import { QuoteView } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

/** The quotes as read models, for the screens. Never an aggregate. */
export interface IQuoteQueries {
  /** The quote with this id, or null when there is none. Who may read it is the query's to decide. */
  findView(id: string): Promise<QuoteView | null>;
  /** The quotes given to one traveller, the most recently given first. Whether each is still valid is the query's to decide. */
  findByTraveller(travellerId: string): Promise<QuoteView[]>;
  /** Whether a quote of the listing is still valid at `at`: its validity ends after it (ADR 86). */
  hasValidForListing(listingId: string, at: Date): Promise<boolean>;
}
