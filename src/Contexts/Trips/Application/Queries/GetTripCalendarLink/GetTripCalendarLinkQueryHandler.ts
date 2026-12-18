import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';

export type GetTripCalendarLinkQuery = { id: string };

/** The caller's own calendar link of a trip, as its secret (ADR 175); to anyone not a member it is refused NotATripMember. */
export class GetTripCalendarLinkQueryHandler extends QueryHandler<
  ITripQueries,
  GetTripCalendarLinkQuery,
  IResult<{ secret: string }>
> {
  async execute({ id }: GetTripCalendarLinkQuery, context: ExecutionContext): Promise<IResult<{ secret: string }>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    const trip = await this.queries.findRecord(id);
    if (!trip) return Result.fail(tripNotFound());
    const member = trip.members.find(m => m.accountId === caller.data.value);
    if (!member) return Result.fail(new NotATripMember());
    return Result.ok({ secret: member.calendarSecret });
  }
}
