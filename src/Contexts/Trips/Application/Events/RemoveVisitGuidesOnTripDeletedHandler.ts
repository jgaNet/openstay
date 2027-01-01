import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { TripDeletedEvent } from '@Contexts/Trips/Domain/Trip/TripEvents';
import { ITakenGuideRepository } from '@Contexts/Trips/Domain/TakenGuide/Ports/ITakenGuideRepository';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';

/**
 * A trip was deleted, and the guides of its visits go with it (ADR 238), but for those travellers took, which stay for them; the shared
 * guides its visits followed are left (ADR 242). The guide of a visit that came from an agenda goes back with it (ADR 243): it is left
 * for the visit's return to move. A fact told twice finds none left.
 */
export class RemoveVisitGuidesOnTripDeletedHandler extends EventHandler<TripDeletedEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly guides: IVisitGuideRepository,
    private readonly taken: ITakenGuideRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: TripDeletedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    // The shared guides its visits followed are left (ADR 242).
    for (const followed of await this.taken.findByTrip(event.payload.tripId)) {
      followed.stopFollowing({ by: event.payload.by, at });
      const left = await this.taken.save(followed);
      if (left.isFailure()) return left;
      publishDomainEvents(followed, context);
    }
    const trip = await this.trips.findById(event.payload.tripId);
    const returning = new Set((trip?.visitsFromAgendas() ?? []).map(each => each.visit.id));
    for (const guide of await this.guides.findByTrip(event.payload.tripId)) {
      if (returning.has(guide.visitId)) continue;
      // One that travellers took stays for them (ADR 242).
      guide.remove({ by: event.payload.by, at, taken: await this.taken.isTaken(guide.id) });
      const saved = await this.guides.save(guide);
      if (saved.isFailure()) return saved;
      publishDomainEvents(guide, context);
    }
    return Result.ok();
  }
}
