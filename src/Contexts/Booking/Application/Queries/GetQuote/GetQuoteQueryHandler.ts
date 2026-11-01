import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IQuoteQueries } from '@Contexts/Booking/Application/Ports/IQuoteQueries';
import { QuoteView } from '@Contexts/Booking/Application/ReadModel/QuoteView';

/** The quote asked for, by its id. */
export interface GetQuoteQuery {
  id: string;
}

/**
 * Only the traveller a quote was given to reads it. For anyone else, and for a quote that was never given, it does
 * not exist. A quote is read as it was given, whatever the listing has said since.
 */
export class GetQuoteQueryHandler extends QueryHandler<IQuoteQueries, GetQuoteQuery, IResult<QuoteView>> {
  async execute({ id }: GetQuoteQuery, context: ExecutionContext): Promise<IResult<QuoteView>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return Result.fail(caller.error);

    const view = await this.queries.findView(id);
    if (!view || view.travellerId !== caller.data.value) {
      return Result.fail(new NotFoundException('Booking', 'Quote not found', { id }));
    }
    return Result.ok(view);
  }
}
