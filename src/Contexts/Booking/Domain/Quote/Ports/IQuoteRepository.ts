import { IResult } from '@Architecture/Domain';

import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';

/** The quotes as aggregates: loaded and saved whole. A quote is saved once, when it is given, and never again. */
export interface IQuoteRepository {
  findById(id: string): Promise<Quote | null>;
  save(quote: Quote): Promise<IResult<undefined>>;
}
