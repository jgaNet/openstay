import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripSecrets } from '@Contexts/Trips/Application/Ports/ITripSecrets';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';

import { JoinTripCommandEvent } from './JoinTripCommandEvent';

/**
 * A signed-in account joins the trip an invitation is to (ADR 179), with a calendar link of their own. An invitation renewed, or a
 * trip deleted, is not found. The result is `{ id }`, the trip's.
 */
export class JoinTripCommandHandler extends CommandHandler<JoinTripCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly secrets: ITripSecrets,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: JoinTripCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;

    const trip = await this.trips.findByInvitation(payload.invitation);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const joined = trip.join({
      accountId: caller.data.value,
      invitation: payload.invitation,
      calendarSecret: this.secrets.generate(),
      at: this.clock(),
    });
    if (joined.isFailure()) return joined;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(trip, context);
    return Result.ok({ id: trip.id });
  }
}
