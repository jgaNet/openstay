import { IResult, Result } from '@Architecture/Domain';

import { ITripSights, TripSight } from '@Contexts/Trips/Application/Ports/ITripSights';
import { TourismNotConfigured } from '@Contexts/Trips/Domain/Trip/TripExceptions';

/** No source of places to visit configured (ADR 189): every proposal of places is refused TourismNotConfigured. */
export class NoTripSights implements ITripSights {
  async sightsAround(): Promise<IResult<TripSight[]>> {
    return Result.fail(new TourismNotConfigured());
  }
}
