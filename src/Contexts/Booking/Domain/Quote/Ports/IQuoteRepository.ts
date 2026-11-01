import { IResult } from '@Architecture/Domain';

import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * The quotes, stored as they were given. A quote never changes after it is given, so the repository only adds one.
 */
export interface IQuoteRepository {
  save(quote: Quote): Promise<IResult<unknown>>;
}
