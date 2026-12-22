import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { JourneyReading } from '@Contexts/Journeys/Application/JourneyReading';
import { IJourneyQueries } from '@Contexts/Journeys/Domain/Journey/Ports/IJourneyQueries';
import { JourneyStandingView } from '@Contexts/Journeys/Domain/Journey/ReadModels';

export type GetMyJourneysQuery = Record<string, never>;

/**
 * The caller's own journeys, open or not, the latest changed first (ADR 195), each read as GetJourney reads it: where it stands and its
 * one next step. What a new conversation reads first, to pick a journey up.
 */
export class GetMyJourneysQueryHandler extends QueryHandler<
  IJourneyQueries,
  GetMyJourneysQuery,
  IResult<JourneyStandingView[]>
> {
  constructor(
    queries: IJourneyQueries,
    private readonly reading: JourneyReading,
  ) {
    super(queries);
  }

  async execute(_query: GetMyJourneysQuery, context: ExecutionContext): Promise<IResult<JourneyStandingView[]>> {
    const caller = requireSignedIn(context, 'Journeys');
    if (caller.isFailure()) return Result.fail(caller.error);
    const journeys = await this.queries.listByOwner(caller.data.value);
    return Result.ok(await Promise.all(journeys.map(journey => this.reading.read(journey, caller.data.value))));
  }
}
