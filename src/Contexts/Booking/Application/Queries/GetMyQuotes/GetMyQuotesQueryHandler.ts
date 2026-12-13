import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IQuoteQueries } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteQueries';
import { isValidAt, MyQuoteView } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

/** `at` is the moment validity is read at; it defaults to Port Ouvert's now, so a caller may read the list at another time. */
export type GetMyQuotesQuery = { at?: Date };

/**
 * The caller's quotes, the most recently given first, each with whether it is still valid at `at`: not past its
 * `validUntil`, booked or not (ADR 28).
 */
export class GetMyQuotesQueryHandler extends QueryHandler<IQuoteQueries, GetMyQuotesQuery, IResult<MyQuoteView[]>> {
  constructor(
    queries: IQuoteQueries,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute({ at = this.clock() }: GetMyQuotesQuery, context: ExecutionContext): Promise<IResult<MyQuoteView[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const quotes = await this.queries.findByTraveller(by.data.value);
    return Result.ok(quotes.map(quote => ({ ...quote, valid: isValidAt(quote.validUntil, at) })));
  }
}
