import { requireObject } from '../fields';
import { HttpError } from '../http';

/** The days of the week, Monday first. */
export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/**
 * The days of the week a stay may start on (`checkInDays`) and end on (`checkOutDays`). Each is a non-empty list of
 * `WEEKDAYS`, in that order. Every day is allowed until the host sets them.
 */
export interface ArrivalDays {
  checkInDays: Weekday[];
  checkOutDays: Weekday[];
}

/** The arrival days of a listing no host has set them for: every day, both ways. */
export const UNDECLARED_ARRIVAL_DAYS: ArrivalDays = {
  checkInDays: [...WEEKDAYS],
  checkOutDays: [...WEEKDAYS],
};

const MILLISECONDS_IN_A_DAY = 86_400_000;

/**
 * The weekday a day falls on, in UTC. `day` is a count of days since 1970-01-01, as `dayOf` gives it.
 */
export function weekdayOf(day: number): Weekday {
  // `getUTCDay` counts Sunday as 0; `WEEKDAYS` counts Monday as 0.
  const sundayFirst = new Date(day * MILLISECONDS_IN_A_DAY).getUTCDay();
  return WEEKDAYS[(sundayFirst + 6) % 7];
}

/**
 * The days a host sets: `checkInDays` and `checkOutDays` in the body, each a list of day names. A missing field, a field
 * that is not a list or a list with a non-string is `400`. An empty list, or a day that is not one of `WEEKDAYS`, is
 * `422`. A day named twice is kept once, and the days are answered in the order of `WEEKDAYS`.
 */
export function parseArrivalDays(body: unknown): ArrivalDays {
  const fields = requireObject(body);
  return {
    checkInDays: daysField(fields, 'checkInDays'),
    checkOutDays: daysField(fields, 'checkOutDays'),
  };
}

function daysField(fields: Record<string, unknown>, field: string): Weekday[] {
  const value = fields[field];
  if (value === undefined) {
    throw new HttpError(400, `${field} is required`);
  }
  if (!Array.isArray(value)) {
    throw new HttpError(400, `${field} must be a list`);
  }
  const named = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') {
      throw new HttpError(400, `${field} must be a list of day names`);
    }
    if (!(WEEKDAYS as readonly string[]).includes(item)) {
      throw new HttpError(422, `${field} must be among ${WEEKDAYS.join(', ')}; ${item} is not`);
    }
    named.add(item);
  }
  if (named.size === 0) {
    throw new HttpError(422, `${field} must name at least one day`);
  }
  return WEEKDAYS.filter(day => named.has(day));
}

/** The arrival days kept as JSON lists of day names, read back in the order of `WEEKDAYS`. */
export function arrivalDaysOf(checkInDaysJson: string, checkOutDaysJson: string): ArrivalDays {
  const days = (json: string) => WEEKDAYS.filter(day => (JSON.parse(json) as string[]).includes(day));
  return { checkInDays: days(checkInDaysJson), checkOutDays: days(checkOutDaysJson) };
}
