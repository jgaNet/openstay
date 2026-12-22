import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { JourneyReading } from '@Contexts/Journeys/Application/JourneyReading';
import { journeyNotFound } from '@Contexts/Journeys/Domain/Journey/JourneyExceptions';
import { IJourneyQueries } from '@Contexts/Journeys/Domain/Journey/Ports/IJourneyQueries';
import { JourneyStandingView } from '@Contexts/Journeys/Domain/Journey/ReadModels';

export type GetJourneyQuery = { id: string };

/**
 * A journey, as its owner reads it (ADR 195): what it keeps, its references as their owners say them now, where it stands and its one
 * next step. To any other account it is not found, as a journey that is not there.
 */
export class GetJourneyQueryHandler extends QueryHandler<
  IJourneyQueries,
  GetJourneyQuery,
  IResult<JourneyStandingView>
> {
  constructor(
    queries: IJourneyQueries,
    private readonly reading: JourneyReading,
  ) {
    super(queries);
  }

  async execute({ id }: GetJourneyQuery, context: ExecutionContext): Promise<IResult<JourneyStandingView>> {
    const caller = requireSignedIn(context, 'Journeys');
    if (caller.isFailure()) return Result.fail(caller.error);

    const journey = await this.queries.findOwned(id, caller.data.value);
    if (!journey) return Result.fail(journeyNotFound());
    return Result.ok(await this.reading.read(journey, caller.data.value));
  }
}
