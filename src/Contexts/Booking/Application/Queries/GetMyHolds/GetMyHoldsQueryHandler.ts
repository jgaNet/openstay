import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHoldQueries } from '@Contexts/Booking/Application/Ports/IHoldQueries';
import { HoldView } from '@Contexts/Booking/Application/ReadModel/HoldView';

/** A signed-in traveller lists the holds they have running: the ones still held, and not yet run out. */
export class GetMyHoldsQueryHandler extends QueryHandler<IHoldQueries, void, IResult<HoldView[]>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<HoldView[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return Result.fail(caller.error);

    return Result.ok(await this.queries.mine(caller.data.value));
  }
}
