import { QuoteView } from '@Contexts/Booking/Application/ReadModel/QuoteView';

/** What Booking reads of quotes, answered from committed rows. Read models only. */
export interface IQuoteQueries {
  /** The quote with this id, as it was given, or undefined when there is none. */
  findView(id: string): Promise<QuoteView | undefined>;
}
