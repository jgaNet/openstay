import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { AgendaEntryAttachedEvent } from '@Contexts/Trips/Domain/Agenda/AgendaEvents';
import { IGuideProgressRepository } from '@Contexts/Trips/Domain/GuideProgress/Ports/IGuideProgressRepository';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';

/**
 * An entry of an agenda was attached to a trip, and its guide follows it (ADR 243): the trip's members read it once the entry is a
 * visit, and each reader's progress moves with it. A guide already in the trip, or none, is nothing to do, so a fact told twice changes
 * nothing.
 */
export class MoveVisitGuideOnAgendaEntryAttachedHandler extends EventHandler<AgendaEntryAttachedEvent> {
  constructor(
    private readonly guides: IVisitGuideRepository,
    private readonly progress: IGuideProgressRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: AgendaEntryAttachedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { entryId, ownerId, tripId } = event.payload;
    const guide = await this.guides.findByVisit(entryId);
    if (!guide || guide.ownerId !== ownerId) return Result.ok();
    guide.moveTo({ tripId, at: this.clock() });
    const saved = await this.guides.save(guide);
    if (saved.isFailure()) return saved;
    await this.progress.moveVisit(entryId, tripId);
    publishDomainEvents(guide, context);
    return Result.ok();
  }
}
