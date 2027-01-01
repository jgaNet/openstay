import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { AgendaEntryReturnedEvent } from '@Contexts/Trips/Domain/Agenda/AgendaEvents';
import { IGuideProgressRepository } from '@Contexts/Trips/Domain/GuideProgress/Ports/IGuideProgressRepository';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';

/**
 * A visit came back from its trip to its owner's agenda, detached or with its trip deleted, and its guide follows it (ADR 243): it is its
 * owner's alone again, no longer shared, and each reader's progress moves with it. A guide no longer in that trip, or none, is nothing
 * to do, so a fact told twice changes nothing.
 */
export class MoveVisitGuideOnAgendaEntryReturnedHandler extends EventHandler<AgendaEntryReturnedEvent> {
  constructor(
    private readonly guides: IVisitGuideRepository,
    private readonly progress: IGuideProgressRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: AgendaEntryReturnedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { entryId, ownerId, tripId } = event.payload;
    const guide = await this.guides.findByVisit(entryId);
    if (!guide || guide.tripId !== tripId) return Result.ok();
    guide.moveTo({ ownerId, at: this.clock() });
    const saved = await this.guides.save(guide);
    if (saved.isFailure()) return saved;
    await this.progress.moveVisit(entryId, null);
    publishDomainEvents(guide, context);
    return Result.ok();
  }
}
