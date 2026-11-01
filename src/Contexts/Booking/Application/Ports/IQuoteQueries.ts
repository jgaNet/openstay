import { QuoteReadModel } from '@Contexts/Booking/Application/ReadModel/QuoteReadModel';

/** The quotes as the read side shows them: what a screen needs, never an aggregate. Who may read one is the query's rule. */
export interface IQuoteQueries {
  /** The quote with this id, or null when none has it. */
  findById(id: string): Promise<QuoteReadModel | null>;

  /** The quotes a traveller was given, the most recently given first (ADR 29). */
  findByTraveller(travellerId: string): Promise<QuoteReadModel[]>;
}
