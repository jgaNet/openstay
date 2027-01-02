import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripSecrets } from '@Contexts/Trips/Application/Ports/ITripSecrets';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';

import { ShareTripCommandEvent } from './ShareTripCommandEvent';

/**
 * A member shares their trip by a public link (the storm trip-review): its key is drawn by the trip's secrets, once; a trip already
 * shared keeps the key it has. Answers the trip's id and the key. Refused NotATripMember, TripNotOverYet.
 */
export class ShareTripCommandHandler extends CommandHandler<ShareTripCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly secrets: ITripSecrets,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ShareTripCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const shared = trip.shareByLink({ by: caller.data.value, key: this.secrets.generate(), at: this.clock() });
    if (shared.isFailure()) return shared;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(trip, context);
    return Result.ok({ id: payload.tripId, key: shared.data });
  }
}
