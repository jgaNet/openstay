import { datesFrom, dayOf } from '../dates';
import { queryValue, requireNumber, requireObject, requireString } from '../fields';
import { HttpError } from '../http';

/** The most nights a stay may take, a host may block at once, and a calendar may be read for. */
export const MAX_NIGHTS = 365;

/**
 * A run of nights. `from` is the first night and `to` the night of checkout, which is not itself one of
 * the nights: the nights are `from` up to the night before `to`. Both are `YYYY-MM-DD`.
 */
export interface NightRange {
  from: string;
  to: string;
  nights: number;
}

/** One night of a calendar: its date, and whether it can be booked. */
export interface CalendarNight {
  date: string;
  available: boolean;
}

/** The range from two dates, checked: both real dates, `to` after `from`, and at most `MAX_NIGHTS` nights. */
function nightRange(from: string, to: string, status: 400 | 422): NightRange {
  const fromDay = dayOf(from);
  if (fromDay === undefined) {
    throw new HttpError(status, 'from must be a date as YYYY-MM-DD');
  }
  const toDay = dayOf(to);
  if (toDay === undefined) {
    throw new HttpError(status, 'to must be a date as YYYY-MM-DD');
  }
  const nights = toDay - fromDay;
  if (nights < 1) {
    throw new HttpError(status, 'to must be after from: a range is at least one night');
  }
  if (nights > MAX_NIGHTS) {
    throw new HttpError(status, `a range is at most ${MAX_NIGHTS} nights`);
  }
  return { from, to, nights };
}

/**
 * The range a host names to block or free: `{ from, to }` in the body. A missing or mistyped field is `400`;
 * a date that is not real, or a range that is not one to `MAX_NIGHTS` nights, is `422`.
 */
export function parseNightRange(body: unknown): NightRange {
  const fields = requireObject(body);
  const from = requireString(fields, 'from');
  const to = requireString(fields, 'to');
  return nightRange(from, to, 422);
}

/** The range a calendar is read for: `from` and `to` in the query. Anything not allowed is `400`. */
export function parseCalendarRange(query: Record<string, unknown>): NightRange {
  const from = queryValue(query, 'from');
  const to = queryValue(query, 'to');
  if (from === undefined) {
    throw new HttpError(400, 'from is required');
  }
  if (to === undefined) {
    throw new HttpError(400, 'to is required');
  }
  return nightRange(from, to, 400);
}

/** The nights of a range, as `YYYY-MM-DD`, in date order. */
export function nightsOf(range: NightRange): string[] {
  return datesFrom(range.from, range.nights);
}

/**
 * The shortest and longest stay a host sets, in nights. Each is a whole number from 1 to `MAX_NIGHTS`, and
 * the shortest is not above the longest. A missing or mistyped field is `400`; a value not allowed is `422`.
 */
export function parseStayLimits(body: unknown): { minNights: number; maxNights: number } {
  const fields = requireObject(body);
  const minNights = requireNumber(fields, 'minNights');
  const maxNights = requireNumber(fields, 'maxNights');
  for (const [name, value] of [
    ['minNights', minNights],
    ['maxNights', maxNights],
  ] as const) {
    if (!Number.isInteger(value) || value < 1 || value > MAX_NIGHTS) {
      throw new HttpError(422, `${name} must be a whole number of nights from 1 to ${MAX_NIGHTS}`);
    }
  }
  if (minNights > maxNights) {
    throw new HttpError(422, 'minNights must not be above maxNights');
  }
  return { minNights, maxNights };
}
