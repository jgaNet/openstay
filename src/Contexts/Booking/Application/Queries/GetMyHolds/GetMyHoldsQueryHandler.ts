import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { HoldView } from '@Contexts/Booking/Domain/Hold/HoldReadModels';
import { IHoldQueries } from '@Contexts/Booking/Domain/Hold/Ports/IHoldQueries';

/** The caller's holds still running now, the one ending first first: a hold released, used or past its time is not one. */
export class GetMyHoldsQueryHandler extends QueryHandler<IHoldQueries, undefined, IResult<HoldView[]>> {
  constructor(
    queries: IHoldQueries,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(_: undefined, context: ExecutionContext): Promise<IResult<HoldView[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    return Result.ok(await this.queries.findRunningByTraveller(by.data.value, this.clock()));
  }
}
