import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';

import { MarkVisitDoneCommandEvent } from './MarkVisitDoneCommandEvent';

/**
 * A member marks a visit done, or not done again: a step of the day validated or no more, for every member to see. A trip the
 * caller is not a member of is refused NotATripMember; marked as it already is, nothing changes.
 */
export class MarkVisitDoneCommandHandler extends CommandHandler<MarkVisitDoneCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: MarkVisitDoneCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;
    const at = this.clock();

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const marked = trip.markVisitDone({ by, visitId: payload.visitId, done: payload.done, at });
    if (marked.isFailure()) return marked;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(trip, context);
    return Result.ok({ id: payload.visitId });
  }
}
