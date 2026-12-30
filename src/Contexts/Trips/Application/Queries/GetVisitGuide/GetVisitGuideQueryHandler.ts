import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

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
 * version. To anyone else it is refused NotATripMember; a visit without one, a guide not found.
 */
export class GetVisitGuideQueryHandler extends QueryHandler<ITripQueries, GetVisitGuideQuery, IResult<VisitGuideView>> {
  constructor(
    queries: ITripQueries,
    private readonly guides: IVisitGuideQueries,
    private readonly progress: IGuideProgressQueries,
  ) {
    super(queries);
  }

  async execute({ tripId, visitId }: GetVisitGuideQuery, context: ExecutionContext): Promise<IResult<VisitGuideView>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    const trip = await this.queries.findRecord(tripId);
    if (!trip) return Result.fail(tripNotFound());
    if (!trip.members.some(m => m.accountId === caller.data.value)) return Result.fail(new NotATripMember());
    const guide = await this.guides.findByVisit(visitId);
    if (!guide || guide.tripId !== trip.id) return Result.fail(new NotFoundException('Trips', 'Guide not found'));
    const mine = await this.progress.find(visitId, caller.data.value);
    const sounds = soundsOf(guide);
    // The sounds' files and attempts, and whom to tell, are the sweep's: a reader gets each step's sound, or none.
    const { voices, announceTo, ...kept } = guide;
    void voices;
    void announceTo;
    return Result.ok({
      ...kept,
      steps: guide.steps.map(step => ({ ...step, sound: sounds.get(step.id) ?? null })),
      voicing: owesNarrations(guide),
      place: trip.visits.find(v => v.id === visitId)?.place ?? null,
      progress: progressView(
        mine,
        guide.steps.map(s => s.id),
      ),
    });
  }
}
