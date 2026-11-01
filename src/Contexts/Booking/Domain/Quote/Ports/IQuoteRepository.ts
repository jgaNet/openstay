import { IResult } from '@Architecture/Domain';

import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';

export interface IQuoteRepository {
  /** The quote, or null. */
  findById(id: string): Promise<Quote | null>;
  /** A quote is never changed: refuses, with a ConcurrencyConflictException, one already stored. */
  save(quote: Quote): Promise<IResult<void>>;
}
