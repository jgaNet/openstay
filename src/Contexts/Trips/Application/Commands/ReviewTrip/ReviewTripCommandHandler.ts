import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';

import { ReviewTripCommandEvent } from './ReviewTripCommandEvent';

/**
 * A member reviews their trip (the storm trip-review): their stars and their comment, from the trip's last day on, by Akoste's day;
 * said again, it replaces theirs. Answers the trip's id and the review as it is kept. Refused NotATripMember, TripNotOverYet,
 * InvalidTripRating, TripCommentTooLong.
 */
export class ReviewTripCommandHandler extends CommandHandler<ReviewTripCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ReviewTripCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const reviewed = trip.review({
      by: caller.data.value,
      rating: payload.rating,
      comment: payload.comment ?? null,
      at: this.clock(),
    });
    if (reviewed.isFailure()) return reviewed;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(trip, context);
    return Result.ok({ id: payload.tripId, ...reviewed.data });
  }
}
