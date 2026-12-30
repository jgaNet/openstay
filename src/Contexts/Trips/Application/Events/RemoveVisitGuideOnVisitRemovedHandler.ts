import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { VisitRemovedEvent } from '@Contexts/Trips/Domain/Trip/TripEvents';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';

/**
 * A visit was removed from its trip, and its guide goes with it (ADR 238). A guide already gone is nothing to do, so a fact told twice
 * changes nothing.
 */
export class RemoveVisitGuideOnVisitRemovedHandler extends EventHandler<VisitRemovedEvent> {
  constructor(
    private readonly guides: IVisitGuideRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: VisitRemovedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const guide = await this.guides.findByVisit(event.payload.visitId);
    if (!guide || guide.tripId !== event.payload.tripId) return Result.ok();
    guide.remove({ by: event.payload.by, at: this.clock() });
    const saved = await this.guides.save(guide);
    if (saved.isFailure()) return saved;
    publishDomainEvents(guide, context);
    return Result.ok();
  }
}
