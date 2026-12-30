import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripMembers } from '@Contexts/Trips/Application/Ports/ITripMembers';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { IVisitGuideQueries } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideQueries';
import { SharedGuideCard } from '@Contexts/Trips/Domain/VisitGuide/ReadModels';

export type GetSharedGuidesQuery = { tripId: string; visitId: string };

/**
 * The guides other trips shared of the card a visit was kept from (ADR 242), the best rated first, to a member of its trip: none for a
 * visit written by hand, or one that has a guide already, its own or one it took. Refused NotATripMember, a visit not found.
 */
export class GetSharedGuidesQueryHandler extends QueryHandler<
  ITripQueries,
  GetSharedGuidesQuery,
  IResult<SharedGuideCard[]>
> {
  constructor(
    queries: ITripQueries,
    private readonly guides: IVisitGuideQueries,
    private readonly members: ITripMembers,
  ) {
    super(queries);
  }

  async execute(
    { tripId, visitId }: GetSharedGuidesQuery,
    context: ExecutionContext,
  ): Promise<IResult<SharedGuideCard[]>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    const trip = await this.queries.findRecord(tripId);
    if (!trip) return Result.fail(tripNotFound());
    if (!trip.members.some(m => m.accountId === caller.data.value)) return Result.fail(new NotATripMember());
    const visit = trip.visits.find(v => v.id === visitId);
    if (!visit) return Result.fail(new NotFoundException('Trips', 'Visit not found'));
    if (!visit.sourceId) return Result.ok([]);
    const own = await this.guides.findByVisit(visitId);
    if ((own && own.tripId === trip.id) || (await this.guides.takenByVisit(visitId))) return Result.ok([]);
    const shared = await this.guides.sharedOf(visit.sourceId, trip.id);
    const names = await this.members.namesOf([...new Set(shared.map(g => g.authorId))]);
    return Result.ok(shared.map(({ authorId, ...card }) => ({ ...card, author: names.get(authorId) ?? null })));
  }
}
