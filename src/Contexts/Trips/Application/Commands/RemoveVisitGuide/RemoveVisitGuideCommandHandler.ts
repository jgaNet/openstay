import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { ITakenGuideRepository } from '@Contexts/Trips/Domain/TakenGuide/Ports/ITakenGuideRepository';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';

import { RemoveVisitGuideCommandEvent } from './RemoveVisitGuideCommandEvent';

/**
 * A member removes the guide of a visit of their trip (ADR 238); the visit and its note stay as they are. A visit without a guide is
 * refused as a guide not found. Refused NotATripMember. One that travellers took stays for them (ADR 242).
 */
export class RemoveVisitGuideCommandHandler extends CommandHandler<RemoveVisitGuideCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly guides: IVisitGuideRepository,
    private readonly taken: ITakenGuideRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: RemoveVisitGuideCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());
    if (!trip.isMember(by)) return Result.fail(new NotATripMember());

    const guide = await this.guides.findByVisit(payload.visitId);
    if (!guide || guide.tripId !== trip.id) return Result.fail(new NotFoundException('Trips', 'Guide not found'));
    guide.remove({ by, at: this.clock(), taken: await this.taken.isTaken(guide.id) });
    const saved = await this.guides.save(guide);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(guide, context);
    return Result.ok({ id: guide.id });
  }
}
