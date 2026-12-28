import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';

import { SetJourneyEndsCommandEvent } from './SetJourneyEndsCommandEvent';

/**
 * A member says where they set out from to reach the first stage and where they go after the last (the storm journey-ends): each
 * their own, a place given replaces theirs, null forgets it. Refused InvalidJourneyEnd; a trip the caller is not a member of,
 * NotATripMember.
 */
export class SetJourneyEndsCommandHandler extends CommandHandler<SetJourneyEndsCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SetJourneyEndsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const { startPlace, startMode, startTime, endPlace, endMode, endTime } = payload;
    const done = trip.setJourneyEnds({
      startPlace,
      startMode,
      startTime,
      endPlace,
      endMode,
      endTime,
      by: caller.data.value,
      at: this.clock(),
    });
    if (done.isFailure()) return done;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(trip, context);
    return Result.ok({ id: payload.tripId, ...done.data });
  }
}
