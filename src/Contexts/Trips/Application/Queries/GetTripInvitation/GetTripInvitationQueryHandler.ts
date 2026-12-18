import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { TripInvitationView } from '@Contexts/Trips/Domain/Trip/ReadModels';

export type GetTripInvitationQuery = { invitation: string };

/**
 * The trip an invitation is to, as one sees it before joining (ADR 179): its name, its days and how many are in it, nothing of its
 * members nor its plans. Anyone with the link reads it; an invitation renewed or a trip deleted is not found.
 */
export class GetTripInvitationQueryHandler extends QueryHandler<
  ITripQueries,
  GetTripInvitationQuery,
  IResult<TripInvitationView>
> {
  async execute(
    { invitation }: GetTripInvitationQuery,
    _context: ExecutionContext,
  ): Promise<IResult<TripInvitationView>> {
    const trip = await this.queries.findByInvitation(invitation);
    if (!trip) return Result.fail(new NotFoundException('Trips', 'No trip has this invitation'));
    return Result.ok({ id: trip.id, name: trip.name, from: trip.from, to: trip.to, members: trip.members.length });
  }
}
