import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { VisitRemovedEvent } from '@Contexts/Trips/Domain/Trip/TripEvents';
import { ITakenGuideRepository } from '@Contexts/Trips/Domain/TakenGuide/Ports/ITakenGuideRepository';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';

/**
 * A visit was removed from its trip, and its guide goes with it (ADR 238), or stays for the travellers who took it, and a shared guide
 * it followed is left (ADR 242). A guide already gone is nothing to do, so a fact told twice
 * changes nothing.
 */
export class RemoveVisitGuideOnVisitRemovedHandler extends EventHandler<VisitRemovedEvent> {
  constructor(
    private readonly guides: IVisitGuideRepository,
    private readonly taken: ITakenGuideRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: VisitRemovedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    // A shared guide it followed is left (ADR 242).
    const followed = await this.taken.findByVisit(event.payload.visitId);
    if (followed && followed.tripId === event.payload.tripId) {
      followed.stopFollowing({ by: event.payload.by, at });
      const left = await this.taken.save(followed);
      if (left.isFailure()) return left;
      publishDomainEvents(followed, context);
    }
    const guide = await this.guides.findByVisit(event.payload.visitId);
    if (!guide || guide.tripId !== event.payload.tripId) return Result.ok();
    // One that travellers took stays for them (ADR 242).
    guide.remove({ by: event.payload.by, at, taken: await this.taken.isTaken(guide.id) });
    const saved = await this.guides.save(guide);
    if (saved.isFailure()) return saved;
    publishDomainEvents(guide, context);
    return Result.ok();
  }
}
