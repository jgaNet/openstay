import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { TripDeletedEvent } from '@Contexts/Trips/Domain/Trip/TripEvents';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';

/** A trip was deleted, and the guides of its visits go with it (ADR 238). A fact told twice finds none left. */
export class RemoveVisitGuidesOnTripDeletedHandler extends EventHandler<TripDeletedEvent> {
  constructor(
    private readonly guides: IVisitGuideRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: TripDeletedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    for (const guide of await this.guides.findByTrip(event.payload.tripId)) {
      guide.remove({ by: event.payload.by, at: this.clock() });
      const saved = await this.guides.save(guide);
      if (saved.isFailure()) return saved;
      publishDomainEvents(guide, context);
    }
    return Result.ok();
  }
}
