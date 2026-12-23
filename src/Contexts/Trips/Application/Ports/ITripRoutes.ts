import { IResult } from '@Architecture/Domain';

import { LegMode, LegPoint } from '@Contexts/Trips/Domain/Trip/TripLegs';

/** A leg as a route service measures it: the way's kilometres (to one decimal) and its minutes (rounded up). */
export interface MeasuredLeg {
  distanceKm: number;
  minutes: number;
}

/**
 * The legs of a journey through points in turn, measured by an outside route service (ADR 229): for each pair of points one after
 * the other, the way's distance and duration, `null` for a leg it finds no way for. It decides nothing about the trip
 * (DOMAIN-NON-DETERMINISM): what it answers is shown beside the estimate it replaces. Without a service for the mode, the answer is
 * `RoutesNotConfigured`; a service that does not answer, `RoutesUnavailable`.
 */
export interface ITripRoutes {
  legsThrough(points: LegPoint[], mode: LegMode): Promise<IResult<(MeasuredLeg | null)[]>>;
}
