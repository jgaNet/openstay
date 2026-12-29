import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';

import { ChangeStageCommandEvent } from './ChangeStageCommandEvent';

/** A member changes a stage's place or dates, or says its nights were booked elsewhere (ADR 179). A trip the caller is not a member of is refused NotATripMember. */
export class ChangeStageCommandHandler extends CommandHandler<ChangeStageCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ChangeStageCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;
    const at = this.clock();

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const done = trip.changeStage({
      by,
      stageId: payload.stageId,
      place: payload.place,
      checkIn: payload.checkIn,
      checkOut: payload.checkOut,
      bookedElsewhere: payload.bookedElsewhere,
      guide: payload.guide,
      at,
    });
    if (done.isFailure()) return done;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(trip, context);
    return Result.ok({ id: payload.stageId });
  }
}
