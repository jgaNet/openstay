import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { renderTripCalendar } from '@Contexts/Trips/Domain/Trip/TripCalendar';

export type ExportTripCalendarQuery = { secret: string };

/**
 * A member's calendar link read by their calendar application (ADR 177): the trip as an iCalendar file. No sign-in is asked, the secret
 * is the proof; a secret renewed, or a member who left, reads nothing.
 */
export class ExportTripCalendarQueryHandler extends QueryHandler<
  ITripQueries,
  ExportTripCalendarQuery,
  IResult<string>
> {
  constructor(
    queries: ITripQueries,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute({ secret }: ExportTripCalendarQuery, _context: ExecutionContext): Promise<IResult<string>> {
    const source = await this.queries.findCalendar(secret);
    if (!source) return Result.fail(new NotFoundException('Trips', 'No trip calendar has this address'));
    return Result.ok(renderTripCalendar(source, this.clock()));
  }
}
