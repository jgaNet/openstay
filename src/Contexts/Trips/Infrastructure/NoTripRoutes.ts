import { IResult, Result } from '@Architecture/Domain';

import { ITripRoutes, MeasuredLeg } from '@Contexts/Trips/Application/Ports/ITripRoutes';
import { LegMode } from '@Contexts/Trips/Domain/Trip/TripLegs';
import { RoutesNotConfigured } from '@Contexts/Trips/Domain/Trip/TripExceptions';

/** No route service configured (`OPENROUTESERVICE_API_KEY` unset, ADR 229): every journey is refused RoutesNotConfigured. */
export class NoTripRoutes implements ITripRoutes {
  async legsThrough(_points: unknown[], mode: LegMode): Promise<IResult<(MeasuredLeg | null)[]>> {
    return Result.fail(new RoutesNotConfigured(mode));
  }
}
