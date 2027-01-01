import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripMembers } from '@Contexts/Trips/Application/Ports/ITripMembers';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { progressView } from '@Contexts/Trips/Domain/GuideProgress/GuideProgress';
import { IGuideProgressQueries } from '@Contexts/Trips/Domain/GuideProgress/Ports/IGuideProgressQueries';
import { IVisitGuideQueries } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideQueries';
import { VisitGuideView } from '@Contexts/Trips/Domain/VisitGuide/ReadModels';
import { owesNarrations, soundsOf } from '@Contexts/Trips/Domain/VisitGuide/VisitGuide';

export type GetVisitGuideQuery = { tripId: string; visitId: string };

/**
 * The guide of a visit, all of it, as the trip's members read it (ADR 238): its steps in their order with their ids, its sources, its
 * version; the visit's own, or the shared guide it took, as its author keeps it, with its author's first name, its rating and the
 * reader's stars (ADR 242). To anyone else it is refused NotATripMember; a visit without one, a guide not found.
 */
export class GetVisitGuideQueryHandler extends QueryHandler<ITripQueries, GetVisitGuideQuery, IResult<VisitGuideView>> {
  constructor(
    queries: ITripQueries,
    private readonly guides: IVisitGuideQueries,
    private readonly progress: IGuideProgressQueries,
    private readonly members: ITripMembers,
  ) {
    super(queries);
  }

  async execute({ tripId, visitId }: GetVisitGuideQuery, context: ExecutionContext): Promise<IResult<VisitGuideView>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    const trip = await this.queries.findRecord(tripId);
    if (!trip) return Result.fail(tripNotFound());
    if (!trip.members.some(m => m.accountId === caller.data.value)) return Result.fail(new NotATripMember());
    const visit = trip.visits.find(v => v.id === visitId);
    if (!visit) return Result.fail(new NotFoundException('Trips', 'Guide not found'));
    const own = await this.guides.findByVisit(visitId);
    const guide = own && own.tripId === trip.id ? own : await this.guides.takenByVisit(visitId);
    if (!guide) return Result.fail(new NotFoundException('Trips', 'Guide not found'));
    const taken = guide.tripId !== trip.id;
    const reader = caller.data.value;
    const { stars, ...rating } = await this.guides.ratingOf(guide.id, reader);
    const author = taken ? ((await this.members.namesOf([guide.createdBy])).get(guide.createdBy) ?? null) : null;
    const mine = await this.progress.find(visitId, reader);
    const sounds = soundsOf(guide);
    // The sounds' files and attempts, and whom to tell, are the sweep's; the card and the dates of sharing are the server's.
    const { voices, announceTo, sourceId, sharedAt, retiredAt, ownerId, ...kept } = guide;
    void [voices, announceTo, retiredAt, ownerId];
    return Result.ok({
      ...kept,
      // A guide taken is read under the visit that took it.
      tripId: trip.id,
      visitId,
      steps: guide.steps.map(step => ({ ...step, sound: sounds.get(step.id) ?? null })),
      voicing: owesNarrations(guide),
      place: visit.place ?? null,
      progress: progressView(
        mine,
        guide.steps.map(s => s.id),
      ),
      shared: (sharedAt ?? null) !== null,
      taken,
      mayShare: !taken && guide.createdBy === reader && !!sourceId,
      author,
      rating,
      myStars: taken ? stars : null,
    });
  }
}
