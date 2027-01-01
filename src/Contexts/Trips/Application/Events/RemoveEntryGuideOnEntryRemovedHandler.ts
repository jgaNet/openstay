import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { AgendaEntryRemovedEvent } from '@Contexts/Trips/Domain/Agenda/AgendaEvents';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';

/**
 * An entry was removed from its agenda, and its guide goes with it (ADR 243), its sounds too. A guide already gone, or one that is not
 * in that agenda, is nothing to do, so a fact told twice changes nothing.
 */
export class RemoveEntryGuideOnEntryRemovedHandler extends EventHandler<AgendaEntryRemovedEvent> {
  constructor(
    private readonly guides: IVisitGuideRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: AgendaEntryRemovedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { entryId, ownerId } = event.payload;
    const guide = await this.guides.findByVisit(entryId);
    if (!guide || guide.ownerId !== ownerId) return Result.ok();
    guide.remove({ by: ownerId, at: this.clock() });
    const saved = await this.guides.save(guide);
    if (saved.isFailure()) return saved;
    publishDomainEvents(guide, context);
    return Result.ok();
  }
}
