import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { FollowingStages } from '@Contexts/Trips/Domain/Trip/StageMove';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { RescheduleStageCommandEvent } from './RescheduleStageCommandEvent';

/**
 * A member moves a stage of a trip in one call, and the rest of the trip follows as they say (ADR 228): one transaction, one fact,
 * whole or refused whole by the trip's rule. Asked again with the same dates, it moves nothing. Answers what it moved.
 */
export class RescheduleStageCommandHandler extends CommandHandler<RescheduleStageCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: RescheduleStageCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const done = trip.rescheduleStage({
      by: caller.data.value,
      stageId: payload.stageId,
      checkIn: payload.checkIn,
      checkOut: payload.checkOut,
      following: payload.following as FollowingStages | undefined,
      extendTrip: payload.extendTrip,
      moveVisits: payload.moveVisits,
      at: this.clock(),
    });
    if (done.isFailure()) return done;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(trip, context);
    const { stagesMoved, visitsMoved, tripDays } = done.data;
    return Result.ok({ id: payload.stageId, stagesMoved, visitsMoved, tripDays });
  }
}
