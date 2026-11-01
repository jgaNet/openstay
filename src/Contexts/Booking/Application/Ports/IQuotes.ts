import { IResult } from '@Architecture/Domain';

import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * The quotes as the write side needs them: a quote is written once and never changed, so the port stores a new one and
 * is never asked for one to change. Its reads are the read side's (IQuoteQueries).
 */
export interface IQuotes {
  save(quote: Quote): Promise<IResult<unknown>>;
}
