import { IResult, Result } from '@Architecture/Domain';

import { ITravelTimes } from '@Contexts/Booking/Application/Ports/ITravelTimes';
import { TravelTimesNotConfigured } from '@Contexts/Booking/Domain/Search/SearchExceptions';

/** No travel-time service on this server (no `OPENROUTESERVICE_API_KEY`): a search by journey is refused, every other one runs. */
export class NoTravelTimes implements ITravelTimes {
  async minutesFrom(): Promise<IResult<(number | null)[]>> {
    return Result.fail(new TravelTimesNotConfigured());
  }
}
