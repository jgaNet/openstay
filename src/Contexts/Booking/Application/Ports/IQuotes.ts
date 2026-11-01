import { IResult } from '@Architecture/Domain';

import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * The quotes as the write side needs them: a quote is written once and never changed. A booking loads one to book from
 * it, and nothing changes it. Its reads are the read side's (IQuoteQueries).
 */
export interface IQuotes {
  save(quote: Quote): Promise<IResult<unknown>>;

  /** The quote with this id, or null when none has it. */
  load(id: string): Promise<Quote | null>;
}
