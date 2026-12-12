import { IResult, Result } from '@Architecture/Domain';

import { DAY_MS, nightOf, parseDay } from '@Contexts/Booking/Domain/Night';

import {
  ClosedToArrival,
  ClosedToDeparture,
  InvalidNightRestriction,
  StayTooShortFromArrival,
} from './CalendarExceptions';

/**
 * The restrictions of one night (the hotel-distribution storm): the least number of nights of a stay arriving that night (null for none),
 * and whether no stay may arrive, or leave, on that day.
 */
export interface NightRestriction {
  minNightsFromArrival: number | null;
  closedToArrival: boolean;
  closedToDeparture: boolean;
}

/** A night's restrictions as they are kept: YYYY-MM-DD with its restrictions. */
export interface NightRestrictionSnapshot extends NightRestriction {
  date: string;
}

/**
 * A change to one night's restrictions: what is given replaces what the night had, and what is left out (undefined) keeps it — the
 * channel manager may say one restriction of a night and not the others.
 */
export interface NightRestrictionChange {
  date: string;
  minNightsFromArrival?: number | null;
  closedToArrival?: boolean;
  closedToDeparture?: boolean;
}

export const MIN_NIGHTS_MAX = 365;

/** A least number of nights is none, or a whole number from 1 to 365; 1 is no restriction at all, and is kept as none. */
export function minNightsOf(raw: unknown): IResult<number | null> {
  if (raw === null || raw === undefined) return Result.ok(null);
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > MIN_NIGHTS_MAX)
    return Result.fail(new InvalidNightRestriction(raw));
  return Result.ok(raw === 1 ? null : raw);
}

/** Whether a night's restrictions restrict nothing, so that it need not be kept. */
export function restrictsNothing(restriction: NightRestriction): boolean {
  return restriction.minNightsFromArrival === null && !restriction.closedToArrival && !restriction.closedToDeparture;
}

/**
 * Whether a stay of these nights (YYYY-MM-DD, in date order) meets the restrictions: its arrival night is not closed to arrival and asks
 * no more nights than the stay has, and the day it leaves, the day after its last night, is not closed to departure. Refused by the name
 * of the first restriction it breaks.
 */
export function meetRestrictions(
  nights: string[],
  restrictionOf: (night: string) => NightRestriction | undefined,
): IResult<undefined> {
  if (nights.length === 0) return Result.ok();
  const arrival = nights[0];
  const departure = nightOf(new Date((parseDay(nights[nights.length - 1]) as Date).getTime() + DAY_MS));

  const onArrival = restrictionOf(arrival);
  if (onArrival?.closedToArrival) return Result.fail(new ClosedToArrival(arrival));
  if (onArrival?.minNightsFromArrival && nights.length < onArrival.minNightsFromArrival)
    return Result.fail(new StayTooShortFromArrival(arrival, onArrival.minNightsFromArrival));
  if (restrictionOf(departure)?.closedToDeparture) return Result.fail(new ClosedToDeparture(departure));
  return Result.ok();
}
