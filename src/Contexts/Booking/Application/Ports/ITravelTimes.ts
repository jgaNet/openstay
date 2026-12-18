import { IResult } from '@Architecture/Domain';

import { TravelMode } from '@Contexts/Booking/Domain/Search/Search';

/** A point of the map, in degrees. */
export interface TravelPoint {
  latitude: number;
  longitude: number;
}

/**
 * How long a journey takes from a point to each of several others, by a mode (ADR 175), asked of an outside system: the minutes,
 * rounded up, in the order of the points given, `null` for a point it finds no way to. It decides nothing about the search: the search
 * keeps the listings within the minutes asked (DOMAIN-NON-DETERMINISM). Without a service configured, the answer is
 * `TravelTimesNotConfigured`; a service that does not answer, `TravelTimesUnavailable`.
 */
export interface ITravelTimes {
  minutesFrom(from: TravelPoint, to: TravelPoint[], mode: TravelMode): Promise<IResult<(number | null)[]>>;
}
