import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IQuoteQueries } from '@Contexts/Booking/Application/Ports/IQuoteQueries';
import { QuoteReadModel } from '@Contexts/Booking/Application/ReadModel/QuoteReadModel';

/** A quote for the traveller who asked for it, and for nobody else: anyone else is told it is not found (ADR 6). */
export class GetQuoteQueryHandler extends QueryHandler<IQuoteQueries, string, IResult<QuoteReadModel>> {
  async execute(quoteId: string, context: ExecutionContext): Promise<IResult<QuoteReadModel>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const quote = await this.queries.findById(quoteId);
    if (!quote || quote.travellerId !== caller.data.value) {
      return Result.fail(new NotFoundException('Booking', 'Quote not found'));
    }
    return Result.ok(quote);
  }
}
