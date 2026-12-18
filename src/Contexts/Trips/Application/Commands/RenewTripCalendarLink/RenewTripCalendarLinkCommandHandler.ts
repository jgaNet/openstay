import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripSecrets } from '@Contexts/Trips/Application/Ports/ITripSecrets';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';

import { RenewTripCalendarLinkCommandEvent } from './RenewTripCalendarLinkCommandEvent';

/** A member renews their own calendar link of a trip; the old one answers no more. (ADR 177). A trip the caller is not a member of is refused NotATripMember. */
export class RenewTripCalendarLinkCommandHandler extends CommandHandler<RenewTripCalendarLinkCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly secrets: ITripSecrets,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: RenewTripCalendarLinkCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;
    const at = this.clock();

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const done = trip.renewCalendarLink({ by, calendarSecret: this.secrets.generate(), at });
    if (done.isFailure()) return done;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(trip, context);
    return Result.ok({ id: payload.tripId, secret: done.data });
  }
}
