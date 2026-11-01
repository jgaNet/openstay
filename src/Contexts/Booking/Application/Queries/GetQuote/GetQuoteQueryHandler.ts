import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IQuoteQueries } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteQueries';
import { QuoteView } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

export type GetQuoteQuery = { quoteId: string };

/**
 * A quote as the traveller who asked for it reads it. Any other caller, and an id that is not there, is the same
 * refusal: the quote is not found.
 */
export class GetQuoteQueryHandler extends QueryHandler<IQuoteQueries, GetQuoteQuery, IResult<QuoteView>> {
  async execute({ quoteId }: GetQuoteQuery, context: ExecutionContext): Promise<IResult<QuoteView>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const quote = await this.queries.findView(quoteId);
    if (!quote || quote.travellerId !== by.data.value) {
      return Result.fail(new NotFoundException('Booking', 'Quote not found'));
    }
    return Result.ok(quote);
  }
}
