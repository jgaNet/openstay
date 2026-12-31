import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';

import { RemindVisitCommandEvent } from './RemindVisitCommandEvent';

/**
 * A member's own reminder before a visit (the storm visit-reminders): their calendar of the trip warns them that many minutes before
 * its time. Refused InvalidReminder; a trip the caller is not a member of, NotATripMember; set as it already is, nothing changes.
 */
export class RemindVisitCommandHandler extends CommandHandler<RemindVisitCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: RemindVisitCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const set = trip.remindVisit({
      by: caller.data.value,
      visitId: payload.visitId,
      minutes: payload.minutes,
      at: this.clock(),
    });
    if (set.isFailure()) return set;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(trip, context);
    return Result.ok({ id: payload.visitId, minutes: set.data });
  }
}
