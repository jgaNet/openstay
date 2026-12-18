import { IResult } from '@Architecture/Domain';

import { ITravelTimes, TimedJourney, TravelPoint } from '@Contexts/Booking/Application/Ports/ITravelTimes';
import { TravelMode } from '@Contexts/Booking/Domain/Search/Search';

/**
 * Each mode timed by its own service (ADR 176): the roads by openrouteservice, the timetables by Akoste (ADR 177). A mode with no service is
 * answered by the one given for it all the same, which refuses it when it has no key.
 */
export class TravelTimesByMode implements ITravelTimes {
  constructor(private readonly services: Record<TravelMode, ITravelTimes>) {}

  minutesFrom(from: TravelPoint, to: TravelPoint[], journey: TimedJourney): Promise<IResult<(number | null)[]>> {
    return this.services[journey.mode].minutesFrom(from, to, journey);
  }
}
