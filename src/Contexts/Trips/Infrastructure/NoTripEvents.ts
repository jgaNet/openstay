import { IResult, Result } from '@Architecture/Domain';

import { ITripEvents, TripEvent } from '@Contexts/Trips/Application/Ports/ITripEvents';
import { TourismNotConfigured } from '@Contexts/Trips/Domain/Trip/TripExceptions';

/** No source of events configured (`DATATOURISME_API_KEY` unset, ADR 189): every proposal of events is refused TourismNotConfigured. */
export class NoTripEvents implements ITripEvents {
  async eventsAround(): Promise<IResult<TripEvent[]>> {
    return Result.fail(new TourismNotConfigured());
  }
}
