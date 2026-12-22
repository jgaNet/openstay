import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IJourneyQueries } from '@Contexts/Journeys/Domain/Journey/Ports/IJourneyQueries';
import { JourneyView } from '@Contexts/Journeys/Domain/Journey/ReadModels';

export type GetMyJourneysQuery = Record<string, never>;

/** The caller's own journeys, open or not, the latest changed first (ADR 195). */
export class GetMyJourneysQueryHandler extends QueryHandler<
  IJourneyQueries,
  GetMyJourneysQuery,
  IResult<JourneyView[]>
> {
  async execute(_query: GetMyJourneysQuery, context: ExecutionContext): Promise<IResult<JourneyView[]>> {
    const caller = requireSignedIn(context, 'Journeys');
    if (caller.isFailure()) return Result.fail(caller.error);
    return Result.ok(await this.queries.listByOwner(caller.data.value));
  }
}
