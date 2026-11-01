import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHoldQueries } from '@Contexts/Booking/Application/Ports/IHoldQueries';
import { HoldReadModel } from '@Contexts/Booking/Application/ReadModel/HoldReadModel';

/** The signed-in traveller's own holds that are still running at this moment: a hold whose time has passed is not listed (ADR 24). */
export class GetMyHoldsQueryHandler extends QueryHandler<IHoldQueries, undefined, IResult<HoldReadModel[]>> {
  async execute(_: undefined, context: ExecutionContext): Promise<IResult<HoldReadModel[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const at = new Date().toISOString();
    return Result.ok(await this.queries.findRunningByTraveller(caller.data.value, at));
  }
}
