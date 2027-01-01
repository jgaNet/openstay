import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAgendaQueries } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaQueries';
import { progressView } from '@Contexts/Trips/Domain/GuideProgress/GuideProgress';
import { IGuideProgressQueries } from '@Contexts/Trips/Domain/GuideProgress/Ports/IGuideProgressQueries';
import { IVisitGuideQueries } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideQueries';
import { VisitGuideView } from '@Contexts/Trips/Domain/VisitGuide/ReadModels';
import { owesNarrations, soundsOf } from '@Contexts/Trips/Domain/VisitGuide/VisitGuide';

export type GetEntryGuideQuery = { entryId: string };

/**
 * The guide of an entry of the reader's agenda, all of it (ADR 243), as a visit's is read: its steps in their order with their ids and
 * their sounds, its sources, its version and where the reader is in it. No trip: `tripId` is null and `visitId` the entry's id. An
 * entry of someone else's agenda, or one without a guide, is a guide not found.
 */
export class GetEntryGuideQueryHandler extends QueryHandler<
  IAgendaQueries,
  GetEntryGuideQuery,
  IResult<VisitGuideView>
> {
  constructor(
    queries: IAgendaQueries,
    private readonly guides: IVisitGuideQueries,
    private readonly progress: IGuideProgressQueries,
  ) {
    super(queries);
  }

  async execute({ entryId }: GetEntryGuideQuery, context: ExecutionContext): Promise<IResult<VisitGuideView>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return Result.fail(caller.error);
    const reader = caller.data.value;
    const agenda = await this.queries.findByOwner(reader);
    const entry = agenda?.entries.find(e => e.id === entryId);
    const guide = entry ? await this.guides.findByVisit(entryId) : null;
    if (!entry || !guide || guide.ownerId !== reader)
      return Result.fail(new NotFoundException('Trips', 'Guide not found'));
    const mine = await this.progress.find(entryId, reader);
    const sounds = soundsOf(guide);
    // The sounds' files and attempts, and whom to tell, are the sweep's; an agenda's guide is its owner's alone, never shared.
    const { voices, announceTo, sourceId, sharedAt, retiredAt, ownerId, ...kept } = guide;
    void [voices, announceTo, sourceId, sharedAt, retiredAt, ownerId];
    return Result.ok({
      ...kept,
      tripId: null,
      visitId: entryId,
      steps: guide.steps.map(step => ({ ...step, sound: sounds.get(step.id) ?? null })),
      voicing: owesNarrations(guide),
      place: entry.place ?? null,
      progress: progressView(
        mine,
        guide.steps.map(s => s.id),
      ),
      shared: false,
      taken: false,
      mayShare: false,
      author: null,
      rating: { average: null, count: 0 },
      myStars: null,
    });
  }
}
