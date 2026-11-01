import { QuoteView } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

/** The quotes as read models, for the screens. Never an aggregate. */
export interface IQuoteQueries {
  /** The quote with this id, or null when there is none. Who may read it is the query's to decide. */
  findView(id: string): Promise<QuoteView | null>;
}
