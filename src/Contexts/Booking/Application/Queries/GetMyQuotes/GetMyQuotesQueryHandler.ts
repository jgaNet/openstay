import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IQuoteQueries } from '@Contexts/Booking/Application/Ports/IQuoteQueries';
import { QuoteSummary, quoteSummaryShownAt } from '@Contexts/Booking/Application/ReadModel/QuoteSummary';

/** The signed-in traveller's own quotes, the most recently given first, each as it shows at this moment (ADR 29). */
export class GetMyQuotesQueryHandler extends QueryHandler<IQuoteQueries, undefined, IResult<QuoteSummary[]>> {
  async execute(_: undefined, context: ExecutionContext): Promise<IResult<QuoteSummary[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    // The time is asked once, and given to every quote's validity (DOMAIN-NON-DETERMINISM).
    const at = new Date().toISOString();
    const quotes = await this.queries.findByTraveller(caller.data.value);
    return Result.ok(quotes.map(quote => quoteSummaryShownAt(quote, at)));
  }
}
