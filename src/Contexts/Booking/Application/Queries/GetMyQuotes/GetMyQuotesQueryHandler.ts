import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IQuoteQueries } from '@Contexts/Booking/Application/Ports/IQuoteQueries';
import { TravellerQuoteView } from '@Contexts/Booking/Application/ReadModel/TravellerQuoteView';

/** A signed-in traveller lists the quotes they were given, the most recently given first, each with whether it is still valid. */
export class GetMyQuotesQueryHandler extends QueryHandler<IQuoteQueries, void, IResult<TravellerQuoteView[]>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<TravellerQuoteView[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return Result.fail(caller.error);

    return Result.ok(await this.queries.forTraveller(caller.data.value));
  }
}
