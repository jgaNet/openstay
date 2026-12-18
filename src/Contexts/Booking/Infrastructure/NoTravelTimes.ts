import { IResult, Result } from '@Architecture/Domain';

import { ITravelTimes, TimedJourney, TravelPoint } from '@Contexts/Booking/Application/Ports/ITravelTimes';
import { TravelTimesNotConfigured } from '@Contexts/Booking/Domain/Search/SearchExceptions';

/** No travel-time service on this server for a mode (no key for it): such a journey is refused, every other search runs. */
export class NoTravelTimes implements ITravelTimes {
  async minutesFrom(_: TravelPoint, __: TravelPoint[], journey: TimedJourney): Promise<IResult<(number | null)[]>> {
    return Result.fail(new TravelTimesNotConfigured(journey.mode));
  }
}
