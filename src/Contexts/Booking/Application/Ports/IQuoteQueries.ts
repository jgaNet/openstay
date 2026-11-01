import { QuoteView } from '@Contexts/Booking/Application/ReadModel/QuoteView';
import { TravellerQuoteView } from '@Contexts/Booking/Application/ReadModel/TravellerQuoteView';

/** What Booking reads of quotes, answered from committed rows. Read models only. */
export interface IQuoteQueries {
  /** The quote with this id, as it was given, or undefined when there is none. */
  findView(id: string): Promise<QuoteView | undefined>;
  /**
   * The quotes a traveller was given, the most recently given first, each with whether it is valid as of `at`, the present
   * unless it is given (docs/adr/0026-the-conditions-as-they-were-accepted.md).
   */
  forTraveller(travellerId: string, at?: Date): Promise<TravellerQuoteView[]>;
}
