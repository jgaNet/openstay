import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { NotATripMember } from '@Contexts/Trips/Domain/Trip/TripExceptions';
import { GuideRating } from '@Contexts/Trips/Domain/GuideRating/GuideRating';
import { IGuideRatingRepository } from '@Contexts/Trips/Domain/GuideRating/Ports/IGuideRatingRepository';
import { ITakenGuideRepository } from '@Contexts/Trips/Domain/TakenGuide/Ports/ITakenGuideRepository';
import { NoSharedGuide } from '@Contexts/Trips/Domain/TakenGuide/TakenGuideExceptions';

import { RateSharedGuideCommandEvent } from './RateSharedGuideCommandEvent';

/**
 * A member rates the shared guide a visit of their trip follows (ADR 242): their first rating of it, or a change of it, whichever trip
 * they took it in. Answers the guide's id and the stars. Refused NotATripMember, NoSharedGuide, InvalidGuideRating.
 */
export class RateSharedGuideCommandHandler extends CommandHandler<RateSharedGuideCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly taken: ITakenGuideRepository,
    private readonly ratings: IGuideRatingRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: RateSharedGuideCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;
    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());
    if (!trip.isMember(by)) return Result.fail(new NotATripMember());
    const taken = await this.taken.findByVisit(payload.visitId);
    if (!taken || taken.tripId !== trip.id) return Result.fail(new NoSharedGuide());
    const at = this.clock();
    const found = await this.ratings.find(taken.guideId, by);
    let rating: GuideRating;
    if (found) {
      const changed = found.changeStars({ stars: payload.stars, at });
      if (changed.isFailure()) return changed;
      rating = found;
    } else {
      const rated = GuideRating.rate({ guideId: taken.guideId, accountId: by, stars: payload.stars, at });
      if (rated.isFailure()) return rated;
      rating = rated.data;
    }
    const saved = await this.ratings.save(rating);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(rating, context);
    return Result.ok({ id: taken.guideId, stars: payload.stars });
  }
}
