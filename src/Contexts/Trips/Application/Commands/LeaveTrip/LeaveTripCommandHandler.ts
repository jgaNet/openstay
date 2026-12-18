import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';

import { LeaveTripCommandEvent } from './LeaveTripCommandEvent';

/** A member leaves a trip; their calendar link answers no more. (ADR 177). A trip the caller is not a member of is refused NotATripMember. */
export class LeaveTripCommandHandler extends CommandHandler<LeaveTripCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: LeaveTripCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;
    const at = this.clock();

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const done = trip.leave({ by, at });
    if (done.isFailure()) return done;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(trip, context);
    return Result.ok({ id: payload.tripId });
  }
}
