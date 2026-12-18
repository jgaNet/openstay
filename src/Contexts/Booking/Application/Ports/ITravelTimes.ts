import { IResult } from '@Architecture/Domain';

import { TravelMode } from '@Contexts/Booking/Domain/Search/Search';

/** A point of the map, in degrees. */
export interface TravelPoint {
  latitude: number;
  longitude: number;
}

/** The journey timed: its mode, the longest it may last, in minutes, and when it leaves (a timetable depends on it). */
export interface TimedJourney {
  mode: TravelMode;
  within: number;
  departAt: Date;
}

/**
 * How long a journey takes from a point to each of several others (ADR 175, ADR 176), asked of an outside system: the minutes, in the
 * order of the points given — on the roads as their service answers, by public transport as Akoste works them out from the timetable (ADR 177) —
 * `null` for a point it finds no way to within the journey's minutes. It decides nothing about the search: the search keeps the
 * listings within the minutes asked (DOMAIN-NON-DETERMINISM). Without a service configured for the mode, the answer is
 * `TravelTimesNotConfigured`; a service that does not answer, `TravelTimesUnavailable`.
 */
export interface ITravelTimes {
  minutesFrom(from: TravelPoint, to: TravelPoint[], journey: TimedJourney): Promise<IResult<(number | null)[]>>;
}
