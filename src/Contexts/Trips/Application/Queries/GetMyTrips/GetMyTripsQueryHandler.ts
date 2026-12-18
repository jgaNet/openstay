import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { TripSummaryView } from '@Contexts/Trips/Domain/Trip/ReadModels';

export type GetMyTripsQuery = Record<string, never>;

/** The trips the caller is a member of, the soonest first (ADR 179). */
export class GetMyTripsQueryHandler extends QueryHandler<ITripQueries, GetMyTripsQuery, IResult<TripSummaryView[]>> {
  async execute(_query: GetMyTripsQuery, context: ExecutionContext): Promise<IResult<TripSummaryView[]>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    return Result.ok(await this.queries.listByMember(caller.data.value));
  }
}
